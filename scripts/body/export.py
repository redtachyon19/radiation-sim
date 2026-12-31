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
from parts import CACHE, SEX, load_parts, triangles, weld
from place import depth, skin, warp
from solids import LOW, STEP, solid
from tissues import MATERIALS, ORGAN, ORGANS, PAINT, layer

Pool = get_context('fork').Pool
# The app only shows the man's pelvis, so all of him goes to the cache and pelvis.py cuts it out.
OUT = CACHE / 'full' if SEX == 'male' else Path(__file__).resolve().parents[2] / 'src/body/data' / SEX
CENTER = np.array([0.0, -98.0, -14.0])
LAYERS = {
    'muscles': (('muscle', 'tendons'), 270_000),
    'skeleton': (('skull', 'teeth', 'nose', 'larynx', 'cartilage', 'discs', 'spine', 'ribs', 'pelvis', 'femurs', 'legs', 'arms', 'ligaments'), 190_000),
    'organs': (('brain', 'brainstem', 'eyes', 'trachea', 'bronchi', 'esophagus', 'lungs', 'heart', 'liver', 'gallbladder', 'stomach', 'spleen',
                'pancreas', 'kidneys', 'ureters', 'glands', 'bowel', 'bladder', 'rectum', 'prostate', 'testes', 'reproductive', 'urethra', 'uterus',
                'cervix', 'tubes', 'ovaries', 'vagina', 'glandular', 'thyroid', 'salivary', 'tongue', 'throat', 'linings', 'folds', 'ducts', 'cavity', 'eye parts', 'ear parts'), 170_000 if SEX == 'male' else 240_000),
    'vessels': (('arteries', 'veins', 'nerves', 'lymph'), 60_000),
}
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


def grid_file(tissue, settings=None):
    organ, material, arm = tissue['organ'], tissue['material'], tissue['arm']
    if SEX == 'female':
        import openings
        material = material.copy()
        openings.apply_air(organ, material, settings or openings.values())
    code = organ.astype(np.uint16) * 32 + material * 2 + arm
    code[organ == 0] = 0
    # Codes are small integers. Avoid sorting the entire volume on each editor save.
    present = np.zeros(len(ORGANS) * 32 + 32, dtype=bool)
    present[code] = True
    values = np.flatnonzero(present)
    index = np.cumsum(present, dtype=np.uint8)[code] - 1
    assert len(values) < 256
    solid = organ > 0
    span = [np.flatnonzero(solid.any(axes)) for axes in ((1, 2), (0, 2), (0, 1))]
    first = [int(s[0]) - 1 for s in span]
    if min(first) < 0:
        raise SystemExit('The body reaches the edge of the CT grid. Make the shape shorter, or give the grid more room in scripts/body/solids.py.')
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
    part = OUT / 'tissues.part'
    part.write_bytes(gzip.compress(blob, 9, mtime=0))
    part.replace(OUT / 'tissues.bin')
    print('grid', index.shape, len(pairs), 'labels', len(blob) // 1024, 'KB raw', (OUT / 'tissues.bin').stat().st_size // 1024, 'KB')


def anatomy(tissue, only=None):
    parts = [p for p in load_parts() if not any(p[2] == k for k in ('skin', 'hair', 'omit', 'gums', 'ventricles')) and p[1] != 'eyeball']
    if SEX == 'female':
        import organs
        depth()
        depth(False)
        organs.prepare()
    else:
        import jason
        warp()
        depth(False)
        jason.privates()
        from place import frame
        for region in ('trunk', 'L', 'R'):
            warp(region)
        frame()
        from place import depth as inside
        inside(False, True)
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
                # The bands between the abs, the muscles of the mouth and those in the folds of the groin need small triangles.
                from truth import FACE
                weights *= [8 if 'rectus abdominis' in p[1] or p[1] == 'linea alba' else 6 if re.search(FACE, p[1]) else 5 if re.search('gracilis|anal sphincter', p[1]) else 1 for p in mine]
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
            if name == 'organs' and SEX == 'female':
                from openings import TRIANGLES
                counts = [TRIANGLES.get(p[1], c) for p, c in zip(mine, counts)]
            if name == 'organs' and SEX == 'male':
                # These are seen up close, and their round shape shows every corner. They are light enough as erectile.py makes them.
                close = {'glans penis': 3000, 'corpus spongiosum of penis': 4000, 'corpus cavernosum of penis': 7000, 'urethra': 1186}
                counts = [close.get(p[1], c) for p, c in zip(mine, counts)]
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
            if name == 'vessels' and SEX == 'female':
                from perfusion import branches, refine_trunks
                out = list(refine_trunks(out))
                out.extend(branches(tuple(out)))
            save_layer(name, out, pool.map(fiber_part, [(o[2], o[3], p[1], p[2], belly) for o, p in zip(out, mine)], chunksize=4) if name == 'muscles' else None)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    stages = sys.argv[1:] or ['grid', 'anatomy']
    # One or more layers of the 3D view on their own, such as: export.py organs vessels
    if set(stages) <= set(LAYERS):
        anatomy(dict(np.load(CACHE / 'tissues.npz')) if 'organs' in stages else None, stages)
        sys.exit()
    tissue = dict(np.load(CACHE / 'tissues.npz'))
    if 'grid' in stages:
        grid_file(tissue)
    if 'anatomy' in stages:
        anatomy(tissue)
