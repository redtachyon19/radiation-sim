import gzip
import os
import json
import re
import sys
from multiprocessing import get_context
from pathlib import Path

# Apple's math library locks up in divided work when it uses several threads.
os.environ.setdefault('VECLIB_MAXIMUM_THREADS', '1')

import fast_simplification
import numpy as np
from scipy import ndimage as ndi
from skimage import measure

import female
import looks
from parts import CACHE, SEX, load_parts, triangles, weld
from place import depth, skin, warp
from solids import LOW, STEP, solid
from tissues import MATERIALS, ORGAN, ORGANS, PAINT, layer

Pool = get_context('fork').Pool
OUT = Path(__file__).resolve().parents[2] / 'src/body/data' / SEX
CENTER = np.array([0.0, -98.0, -14.0])
LAYERS = {
    'muscles': (('muscle', 'tendons'), 270_000),
    'skeleton': (('skull', 'teeth', 'nose', 'larynx', 'cartilage', 'discs', 'spine', 'ribs', 'pelvis', 'femurs', 'legs', 'arms', 'ligaments'), 190_000),
    'organs': (('brain', 'brainstem', 'eyes', 'trachea', 'bronchi', 'esophagus', 'lungs', 'heart', 'liver', 'gallbladder', 'stomach', 'spleen',
                'pancreas', 'kidneys', 'ureters', 'glands', 'bowel', 'bladder', 'rectum', 'prostate', 'testes', 'reproductive', 'urethra', 'uterus',
                'cervix', 'tubes', 'ovaries', 'vagina', 'glandular', 'thyroid', 'salivary', 'tongue', 'throat'), 170_000 if SEX == 'male' else 200_000),
    'vessels': (('arteries', 'veins', 'nerves', 'lymph'), 60_000),
}
NIPPLES = np.array([[107.0, -214.0, 1226.5], [-107.0, -214.0, 1226.5]])
SIZE = 1727 / 1656 if SEX == 'male' else 1784 / 1600
STRUCTURE = {kind: organ for kind, organ, _ in PAINT}

def simplify(points, faces, count):
    if len(faces) <= count:
        return points, faces
    points, faces = fast_simplification.simplify(points.astype(np.float32), faces.astype(np.int32), 1 - count / len(faces), agg=7)
    return points, faces


def relax(points, faces, rounds):
    pairs = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    a, b = np.concatenate([pairs, pairs[:, ::-1]]).T
    n = np.maximum(1, np.bincount(a, minlength=len(points)))[:, None]
    for factor in (0.5, -0.53) * rounds:
        mean = np.stack([np.bincount(a, points[b, i], len(points)) for i in range(3)], 1) / n
        points = points + factor * (mean - points)
    return points


def outward(points, faces):
    a, b, c = points[faces[:, 0]], points[faces[:, 1]], points[faces[:, 2]]
    return faces if np.einsum('ij,ij->i', a, np.cross(b, c)).sum() > 0 else faces[:, ::-1]


def reduce_part(job):
    file, count = job
    points, faces = weld(triangles(file))
    points = relax(points, faces, 1)
    small, light = simplify(points, faces, count)
    if len(light) > 1.6 * count:
        first, mask = solid(triangles(file))
        field = ndi.gaussian_filter(np.pad(mask, 3).astype(np.float32), (0.7, 0.7, 0.45))
        small, light = simplify(*contour(field, min(0.42, field.max() / 2), STEP, LOW + (np.array(first) - 3) * STEP), count)
    return small, outward(small, light)


def fiber_part(job):
    from fibers import fibers
    return fibers(*job)


def area(file):
    t = triangles(file)
    return float(np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1).sum() / 2), len(t)


def save_layer(name, parts, fibers=None):
    header, positions, colors, indices = [], [], [], []
    v = i = 0
    for organ, title, points, faces, color in parts:
        used, faces = np.unique(faces, return_inverse=True)
        faces = faces.reshape(-1, 3)
        if fibers:
            fibers[len(header)] = fibers[len(header)][used]
        assert len(used) < 65536, (title, len(used))
        points = (points[used] - CENTER) / 10 * SIZE
        header.append([organ, title, v, len(used), i, faces.size])
        positions.append(points)
        colors.append(None if color is None else np.clip(color[used], 0, 255).astype(np.uint8))
        indices.append(faces.astype(np.uint16).ravel())
        v += len(used)
        i += faces.size
    points = np.concatenate(positions)
    low = points.min(0)
    scale = float((points.max(0) - low).max() / 65535)
    painted = colors[0] is not None
    lines = b''
    if fibers:
        packed = np.concatenate(fibers)
        packed[:, :3] = ((packed[:, :3] - CENTER) / 10 * SIZE - low) / scale
        packed[:, 3] *= 65535
        lines = np.clip(np.round(packed), 0, 65535).astype('<u2').tobytes()
    meta = json.dumps(dict(origin=low.round(5).tolist(), scale=scale, vertices=v, indices=i, painted=painted, fibers=bool(fibers), parts=header)).encode()
    meta += b' ' * (-(len(meta) + 4) % 4)
    blob = b''.join([len(meta).to_bytes(4, 'little'), meta, np.round((points - low) / scale).astype('<u2').tobytes(),
                     np.concatenate(indices).astype('<u2').tobytes(), np.concatenate(colors).tobytes() if painted else b'', lines])
    (OUT / f'{name}.bin').write_bytes(gzip.compress(blob, 9, mtime=0))
    heavy = sorted(parts, key=lambda p: -len(p[3]))[:3]
    print([(p[1], len(p[3])) for p in heavy])
    print(name, len(parts), 'parts', i // 3, 'triangles', (OUT / f'{name}.bin').stat().st_size // 1024, 'KB')


def contour(field, level=0.5, step=STEP, low=LOW):
    points, faces, _, _ = measure.marching_cubes(field.astype(np.float32), level)
    return low + (points + 0.5) * step, faces


def grid_file(tissue):
    organ, material, arm = tissue['organ'], tissue['material'], tissue['arm']
    code = organ.astype(np.uint16) * 32 + material * 2 + arm
    code[organ == 0] = 0
    values, index = np.unique(code, return_inverse=True)
    index = index.reshape(code.shape).astype(np.uint8)
    assert len(values) < 256
    solid = organ > 0
    span = [np.flatnonzero(solid.any(axes)) for axes in ((1, 2), (0, 2), (0, 1))]
    first = [int(s[0]) - 1 for s in span]
    last = [int(s[-1]) + 2 for s in span]
    index = index[tuple(slice(a, b) for a, b in zip(first, last))]
    runs, offsets = [], [0]
    for k in range(index.shape[2]):
        row = index[:, :, k].T.ravel()
        starts = np.concatenate([[0], np.flatnonzero(np.diff(row)) + 1])
        lengths = np.diff(np.append(starts, len(row)))
        out = bytearray()
        for label, length in zip(row[starts].tolist(), lengths.tolist()):
            out.append(label)
            while length > 127:
                out.append(length & 127 | 128)
                length >>= 7
            out.append(length)
        runs.append(bytes(out))
        offsets.append(offsets[-1] + len(out))
    origin = (LOW + np.array(first) * STEP - CENTER) / 10 * SIZE
    pairs = [[None, 'air', 0] if v == 0 else [ORGANS[int(v) // 32 - 1], MATERIALS[int(v) % 32 // 2], int(v) & 1] for v in values]
    meta = json.dumps(dict(size=index.shape, step=(STEP / 10 * SIZE).tolist(), origin=origin.round(4).tolist(), labels=pairs, offsets=offsets)).encode()
    blob = b''.join([len(meta).to_bytes(4, 'little'), meta, *runs])
    (OUT / 'tissues.bin').write_bytes(gzip.compress(blob, 9, mtime=0))
    print('grid', index.shape, len(pairs), 'labels', len(blob) // 1024, 'KB raw', (OUT / 'tissues.bin').stat().st_size // 1024, 'KB')


def refine(points, faces, center, radius):
    near = (np.linalg.norm(points[faces][..., :3] - center, axis=2) < radius).any(1)
    edges = np.sort(np.concatenate([faces[near][:, [a, b]] for a, b in ((0, 1), (1, 2), (2, 0))]), axis=1)
    edges = np.unique(edges, axis=0)
    middle = {tuple(e): len(points) + i for i, e in enumerate(edges.tolist())}
    points = np.concatenate([points, points[edges].mean(1)])
    waiting, done = faces.tolist(), []
    while waiting:
        a, b, c = waiting.pop()
        for u, v, w in ((a, b, c), (b, c, a), (c, a, b)):
            m = middle.get((min(u, v), max(u, v)))
            if m is not None:
                waiting += [[u, m, w], [m, v, w]]
                break
        else:
            done.append([a, b, c])
    return points, np.array(done)


def pigment(points, color, tissue):
    amount = np.zeros(len(points))
    for center in NIPPLES:
        r = np.linalg.norm(points - center, axis=1) + 0.5 * looks.noise(points, (3, 3, 3), 31)
        amount = np.maximum(amount, 0.75 * looks.smoothstep(13, 10, r) + 0.25 * looks.smoothstep(5.5, 4, r))
    low, high = layer(660), layer(840)
    front = int(-120 - LOW[1])
    organ = tissue['organ'][:, :front, low:high]
    away = ndi.distance_transform_edt(~np.isin(organ, [ORGAN['reproductive'], ORGAN['testes']]), sampling=STEP)
    cell = np.floor((points - LOW) / STEP).astype(int) - [0, 0, low]
    inside = ((cell >= 0) & (cell < away.shape)).all(1)
    amount[inside] = np.maximum(amount[inside], 0.7 * looks.smoothstep(16, 7, away[tuple(cell[inside].T)]))
    print('darkened', [int((amount > t).sum()) for t in (0.1, 0.5, 0.9)])
    return color + amount[:, None] * (looks.DARK - color)


def man_skin(tissue):
    from face import paint_skin
    head = np.load(CACHE / 'head.npz')
    body = tissue['body']
    seam = 1398
    below = ndi.gaussian_filter(body[:, :, :layer(1412)].astype(np.float32), (1.0, 1.0, 0.6))
    points, faces = contour(np.pad(below, ((0, 0), (0, 0), (1, 0))))
    points[:, 2] -= STEP[2]
    faces = faces[(points[faces, 2] < seam).all(1)]
    points, faces = simplify(points, faces, 90_000)
    for center in NIPPLES:
        for radius in (18, 16):
            points, faces = refine(points, faces, center, radius)
    faces = outward(points, faces)
    color = np.tile(looks.SKIN, (len(points), 1)) * (1 + 0.02 * looks.noise(points, (8, 8, 8), 11))[:, None]
    color = pigment(points, color, tissue)
    shades = dict(skin=paint_skin, lips=lambda p: head['lipsColors'], eyes=lambda p: head['eyesColors'],
                  hair=lambda p: looks.HAIR * (0.95 + 0.25 * looks.noise(p, (1.3, 7, 6), 21))[:, None])
    pieces = []
    for name, organ, title in (('skin', 'skin', 'Head'), ('lips', 'skin', 'Lips'), ('eyes', 'eyes', 'Eyes')):
        pieces.append((organ, title, head[name], outward(head[name], head[name + 'Faces']), shades[name](head[name])))
    hair, hair_faces = simplify(head['hair'], head['hairFaces'].astype(np.int64), 70_000)
    pieces.append(('hair', 'Hair', hair, outward(hair, hair_faces), shades['hair'](hair)))
    curls, curl_faces = weld(triangles(next(f for f, name, _ in load_parts() if name == 'set of pubic hairs')))
    pieces.append(('hair', 'Pubic hair', curls, outward(curls, curl_faces), shades['hair'](curls)))
    save_layer('skin', [('skin', 'Skin', points, faces, color), *pieces])


def woman_skin(tissue):
    body = tissue['body']
    points, faces, uv = skin()
    eyes = [looks.eye(SEX, side) for side in 'lr']
    lips = points[looks.sample('lips', uv) > 0.6].mean(0)
    joined = np.concatenate([points, uv], 1)
    joined, faces = refine(joined, faces, lips, 24)
    print('skin points', len(points), len(joined))
    points, uv = joined[:, :3], joined[:, 3:]
    pieces = [('skin', 'Skin', points, outward(points, faces), looks.paint(SEX, points, uv))]
    corners = np.cumsum([0, *[len(e[0]) for e in eyes]])
    ball = np.concatenate([e[0] for e in eyes])
    pieces.append(('eyes', 'Eyes', ball, np.concatenate([outward(e[0], e[1]) + c for e, c in zip(eyes, corners)]), np.concatenate([e[2] for e in eyes])))
    shade = lambda p: looks.HAIR * (0.95 + 0.25 * looks.noise(p, (1.3, 7, 6), 21))[:, None]
    for title, (p, f) in zip(('Hair', 'Eyebrows and lashes'), looks.hair(SEX, warp())):
        pieces.append(('hair', title, p, outward(p, f), shade(p)))
    curls, curl_faces = simplify(*female.tuft(body, looks.noise), 24_000)
    pieces.append(('hair', 'Pubic hair', curls, outward(curls, curl_faces), shade(curls)))
    save_layer('skin', pieces)


def anatomy(tissue, only=None):
    parts = [p for p in load_parts() if not any(p[2] == k for k in ('skin', 'hair', 'omit', 'gums', 'ventricles')) and p[1] != 'eyeball']
    if SEX == 'female':
        import organs
        depth()
        depth(False)
        organs.prepare()
    import fibers
    fibers.skeleton()
    with Pool(5) as pool:
        for name, (kinds, budget) in LAYERS.items():
            if only and name not in only:
                continue
            mine = [p for p in parts if p[2] in kinds]
            sizes = pool.map(area, [p[0] for p in mine], chunksize=4)
            weights = np.array([a ** 0.6 for a, _ in sizes])
            if name == 'muscles':
                # The bands between the abs and the muscles of the mouth need small triangles.
                from truth import FACE
                weights *= [8 if 'rectus abdominis' in p[1] or p[1] == 'linea alba' else 6 if re.search(FACE, p[1]) else 1 for p in mine]
            counts = np.minimum([n for _, n in sizes], np.maximum(420 if name == 'muscles' else 160, budget * weights / weights.sum())).astype(int)
            made = np.array([str(p[0]).startswith('extra') for p in mine])
            if made.any():
                # What extra.py makes is already light, except for what it cuts out of small cells.
                own = budget * weights / weights[~made].sum()
                full = np.array([n for _, n in sizes])
                counts = np.where(made, np.where(np.array([p[2] in ('arteries', 'veins', 'nerves', 'ligaments', 'lymph') for p in mine]), full, np.minimum(full, np.maximum(900, 1.6 * own))), np.minimum(full, np.maximum(160, own))).astype(int)
            if name == 'organs':
                # The small round lobes of the milk glands need more triangles than their size gives them.
                counts = [24_000 if p[1].endswith('milk glands') else 9_000 if p[1].endswith('milk ducts') else c for p, c in zip(mine, counts)]
            meshes = pool.map(reduce_part, [(p[0], int(c)) for p, c in zip(mine, counts)], chunksize=2)
            out = [(STRUCTURE[p[2]], p[1].capitalize(), *m, None) for p, m in zip(mine, meshes)]
            if name == 'muscles':
                from fibers import open_sheath
                belly = np.concatenate([o[2] for o in out if 'rectus abdominis' in o[1].lower()])
                out = [(*o[:2], *open_sheath(o[2], o[3], belly), o[4]) if o[1].lower().endswith(('external oblique', 'internal oblique', 'transversus abdominis')) else o for o in out]
            if name == 'organs':
                cord = tissue['organ'] == ORGAN['cord']
                box = ndi.find_objects(cord.astype(np.uint8))[0]
                field = ndi.gaussian_filter(np.pad(cord[box], 3).astype(np.float32), 0.8)
                p, f = contour(field, 0.5, STEP, LOW + (np.array([s.start for s in box]) - 3) * STEP)
                p, f = simplify(p, f, 4000)
                out.append(('cord', 'Spinal cord', p, outward(p, f), None))
            save_layer(name, out, pool.map(fiber_part, [(o[2], o[3], p[1], p[2], belly) for o, p in zip(out, mine)], chunksize=4) if name == 'muscles' else None)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    stages = sys.argv[1:] or ['grid', 'skin', 'anatomy']
    # One or more layers of the 3D view on their own, such as: export.py organs vessels
    if set(stages) <= set(LAYERS):
        anatomy(dict(np.load(CACHE / 'tissues.npz')) if 'organs' in stages else None, stages)
        sys.exit()
    tissue = dict(np.load(CACHE / 'tissues.npz'))
    if 'grid' in stages:
        grid_file(tissue)
    if 'skin' in stages:
        (man_skin if SEX == 'male' else woman_skin)(tissue)
    if 'anatomy' in stages:
        anatomy(tissue)
