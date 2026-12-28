import gzip
import json
import sys
from multiprocessing import Pool
from pathlib import Path

import fast_simplification
import numpy as np
from scipy import ndimage as ndi
from skimage import measure

from parts import CACHE, load_parts, triangles, weld
from solids import LOW, SHAPE, STEP, solid
from tissues import MATERIALS, ORGAN, ORGANS, PAINT, layer

SEX = sys.argv[1] if len(sys.argv) > 1 else 'male'
OUT = Path(__file__).resolve().parents[2] / 'src/body/data' / SEX
CENTER = np.array([0.0, -98.0, -14.0])
LAYERS = {
    'muscles': (('muscle', 'tendons'), 240_000),
    'skeleton': (('skull', 'teeth', 'larynx', 'cartilage', 'discs', 'spine', 'ribs', 'pelvis', 'femurs', 'legs', 'arms'), 190_000),
    'organs': (('brain', 'brainstem', 'eyes', 'trachea', 'bronchi', 'esophagus', 'lungs', 'heart', 'liver', 'gallbladder', 'stomach', 'spleen',
                'pancreas', 'kidneys', 'ureters', 'glands', 'bowel', 'bladder', 'rectum', 'prostate', 'testes', 'reproductive', 'urethra'), 170_000),
    'vessels': (('arteries', 'veins'), 60_000),
}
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
        small, light = simplify(*contour(field, 0.42, STEP, LOW + (np.array(first) - 3) * STEP), count)
    return small, outward(small, light)


def area(file):
    t = triangles(file)
    return float(np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1).sum() / 2), len(t)


def save_layer(name, parts):
    header, positions, colors, indices = [], [], [], []
    v = i = 0
    for organ, title, points, faces, color in parts:
        used, faces = np.unique(faces, return_inverse=True)
        faces = faces.reshape(-1, 3)
        assert len(used) < 65536, (title, len(used))
        points = (points[used] - CENTER) / 10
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
    meta = json.dumps(dict(origin=low.round(5).tolist(), scale=scale, vertices=v, indices=i, painted=painted, parts=header)).encode()
    meta += b' ' * (-(len(meta) + 4) % 4)
    blob = b''.join([len(meta).to_bytes(4, 'little'), meta, np.round((points - low) / scale).astype('<u2').tobytes(),
                     np.concatenate(indices).astype('<u2').tobytes(), np.concatenate(colors).tobytes() if painted else b''])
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
    origin = (LOW + np.array(first) * STEP - CENTER) / 10
    pairs = [[None, 'air', 0] if v == 0 else [ORGANS[int(v) // 32 - 1], MATERIALS[int(v) % 32 // 2], int(v) & 1] for v in values]
    meta = json.dumps(dict(size=index.shape, step=(STEP / 10).tolist(), origin=origin.round(4).tolist(), labels=pairs, offsets=offsets)).encode()
    blob = b''.join([len(meta).to_bytes(4, 'little'), meta, *runs])
    (OUT / 'tissues.bin').write_bytes(gzip.compress(blob, 9, mtime=0))
    print('grid', index.shape, len(pairs), 'labels', len(blob) // 1024, 'KB raw', (OUT / 'tissues.bin').stat().st_size // 1024, 'KB')


def compact(points, faces, color):
    used, index = np.unique(faces, return_inverse=True)
    return points[used], index.reshape(-1, 3), color[used]


def skin_file(tissue, head):
    from face import SKIN, noise, paint_skin
    body = tissue['body']
    below = ndi.gaussian_filter(body[:, :, :layer(1412)].astype(np.float32), (1.0, 1.0, 0.6))
    points, faces = contour(np.pad(below, ((0, 0), (0, 0), (1, 0))))
    points[:, 2] -= STEP[2]
    faces = faces[(points[faces, 2] < 1398).all(1)]
    points, faces = simplify(points, faces, 90_000)
    faces = outward(points, faces)
    color = np.tile(SKIN, (len(points), 1)) * (1 + 0.02 * noise(points, (8, 8, 8), 11))[:, None]
    top, top_faces = head['skin'], head['skinFaces'].astype(np.int64)
    top_faces = top_faces[(top[top_faces, 2] > 1396).all(1)]
    front = (top[top_faces, 1] < -118).all(1) & (top[top_faces, 2] > 1418).all(1)
    pieces = []
    for keep, count, title in ((front, 100_000, 'Face'), (~front, 45_000, 'Head')):
        p, f = simplify(top, top_faces[keep], count)
        pieces.append(('skin', title, p, outward(p, f), paint_skin(p)))
    eyes = ('eyes', 'Eyes', head['eyes'], outward(head['eyes'], head['eyesFaces']), head['eyesColors'])
    hair, hair_faces = simplify(head['hair'], head['hairFaces'].astype(np.int64), 70_000)
    shade = np.array([27, 20, 18.0]) * (0.95 + 0.25 * noise(hair, (1.3, 7, 6), 21))[:, None]
    middle = points[faces].mean(1)
    cell = np.clip(((middle - LOW) / STEP).astype(int), 0, np.array(SHAPE) - 1)
    hidden = (middle[:, 2] > 598) & (middle[:, 2] < 955) & (np.abs(middle[:, 0]) < 190) & ~tissue['arm'][tuple(cell.T)]
    trunk = [('skin', title, *compact(points, faces[keep], color)) for keep, title in ((~hidden, 'Skin'), (hidden, 'Under the shorts'))]
    save_layer('skin', [*trunk, *pieces, eyes, ('hair', 'Hair', hair, outward(hair, hair_faces), shade)])


def shorts_file(tissue):
    low, high = layer(590), layer(972)
    trunk = (tissue['body'] & ~tissue['arm'])[:, :, low - 8:high + 8]
    for k in range(trunk.shape[2]):
        marks, n = ndi.label(trunk[:, :, k])
        sizes = np.bincount(marks.ravel())
        sizes[0] = 0
        trunk[:, :, k] = np.isin(marks, np.flatnonzero(sizes > 2500)) | (trunk[:, :, k] & (np.abs(LOW[0] + np.arange(SHAPE[0]))[:, None] < 60))
    small = trunk[::2, ::2]
    grown = ndi.distance_transform_edt(~small, sampling=2) < 17
    cloth = (ndi.distance_transform_edt(grown, sampling=2) > 11) | small
    field = ndi.gaussian_filter(cloth.astype(np.float32), 2.6)
    field[:, :, :8] = 0
    field[:, :, -8:] = 0
    points, faces = contour(field, 0.30, np.array([2.0, 2, 2]), LOW + [0, 0, 2 * (low - 8)])
    points, faces = simplify(points, faces, 16_000)
    fold = np.sin(points[:, 0] / 9 + 0.03 * points[:, 2]) * 0.5
    color = np.array([44, 58, 78.0]) * (1 + 0.05 * fold)[:, None]
    color[points[:, 2] > 952] = (30, 40, 55)
    save_layer('shorts', [('shorts', 'Shorts', points, outward(points, faces), color)])


def anatomy(tissue):
    parts = [p for p in load_parts() if not any(p[2] == k for k in ('skin', 'hair', 'omit', 'gums', 'ventricles')) and p[1] != 'eyeball']
    with Pool(4) as pool:
        for name, (kinds, budget) in LAYERS.items():
            mine = [p for p in parts if p[2] in kinds]
            sizes = pool.map(area, [p[0] for p in mine], chunksize=4)
            weights = np.array([a ** 0.6 for a, _ in sizes])
            counts = np.minimum([n for _, n in sizes], np.maximum(160, budget * weights / weights.sum())).astype(int)
            meshes = pool.map(reduce_part, [(p[0], int(c)) for p, c in zip(mine, counts)], chunksize=2)
            out = [(STRUCTURE[p[2]], p[1].capitalize(), *m, None) for p, m in zip(mine, meshes)]
            if name == 'organs':
                cord = tissue['organ'] == ORGAN['cord']
                box = ndi.find_objects(cord.astype(np.uint8))[0]
                field = ndi.gaussian_filter(np.pad(cord[box], 3).astype(np.float32), 0.8)
                p, f = contour(field, 0.5, STEP, LOW + (np.array([s.start for s in box]) - 3) * STEP)
                p, f = simplify(p, f, 4000)
                out.append(('cord', 'Spinal cord', p, outward(p, f), None))
            save_layer(name, out)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    tissue = dict(np.load(CACHE / 'tissues.npz'))
    stages = sys.argv[2:] or ['grid', 'skin', 'shorts', 'anatomy']
    if 'grid' in stages:
        grid_file(tissue)
    if 'skin' in stages:
        skin_file(tissue, np.load(CACHE / 'head.npz'))
    if 'shorts' in stages:
        shorts_file(tissue)
    if 'anatomy' in stages:
        anatomy(tissue)
