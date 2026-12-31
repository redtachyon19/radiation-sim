"""Smaller copies of the finished files, for the small body on the home screen. Every part stays, in the same order, with fewer triangles, so the same code draws both.
The man's files are small enough already, so only his pictures get a smaller copy.

    SEX=female python3 light.py    or SEX=male
One or more layers on their own: SEX=female python3 light.py skin"""
import gzip
import json
import subprocess
import sys
from multiprocessing import Pool
from pathlib import Path

import fast_simplification
import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from under import OUT, SEX, read

# The share of the triangles that stays in each layer.
SHARE = {'skin': 0.42, 'fat': 0.12, 'muscles': 0.25, 'skeleton': 0.3, 'organs': 0.3, 'vessels': 0.22}
LEAST = 120
SIZE = {'color': 1024, 'relief': 1024, 'rough': 512}


def steady(points, faces, share):
    """Like fewer, but every edge stays where it is. The skin comes in pieces, and any change to their edges opens gaps at the neck, the shoulders and the groin."""
    goal = int(len(faces) * share) * 3
    sent = np.array([len(points), faces.size, goal], '<u4').tobytes() + points.astype('<f4').tobytes() + faces.astype('<u4').tobytes()
    kept = subprocess.run(['node', Path(__file__).with_name('fewer.ts')], input=sent, stdout=subprocess.PIPE, check=True).stdout
    used, light = np.unique(np.frombuffer(kept, '<u4'), return_inverse=True)
    return points[used], light.reshape(-1, 3), used


def fewer(job):
    """The new points and triangles of a part, and for each new point the old one that it takes its picture and direction from."""
    points, faces, share, whole = job
    if len(faces) * share < LEAST:
        return points, faces, np.arange(len(points))
    if whole:
        return steady(points, faces, share)
    small, light = fast_simplification.simplify(points.astype(np.float32), faces.astype(np.int32), 1 - share, agg=7)
    used, light = np.unique(light, return_inverse=True)
    small, light = small[used], light.reshape(-1, 3)
    source = cKDTree(points).query(small)[1]
    # Where two pieces of a picture meet, a point must keep to its own piece.
    piece = lambda n, f: connected_components(coo_matrix((np.ones(f.size), (f.ravel(), np.roll(f, 1, 1).ravel())), (n, n)), directed=False)[1]
    old, new = piece(len(points), faces), piece(len(small), light)
    for k in range(new.max() + 1):
        mine = np.flatnonzero(new == k)
        home = np.bincount(old[source[mine]]).argmax()
        there = np.flatnonzero(old == home)
        source[mine] = there[cKDTree(points[there]).query(small[mine])[1]]
    return small, light, source


def layer(name, pool):
    blob, head, start, points, indices = read(name)
    n, at = head['vertices'], start + head['vertices'] * 6 + head['indices'] * 2
    # What else is stored for each point, in the order of layers.ts.
    extras = []
    for there, kind, width in ((head['painted'], 'u1', 3), (head.get('uv'), '<u2', 2), (head.get('uv'), '<i2', 3), (head.get('fibers'), '<u2', 4)):
        if there:
            extras.append(np.frombuffer(blob, kind, n * width, at).reshape(-1, width))
            at += extras[-1].nbytes
    assert at == len(blob) and not head.get('pictures'), name
    parts = head['parts']
    # Hair is made of flat, open locks, which do not stand being simplified.
    jobs = [(points[v:v + c], indices[i:i + m].reshape(-1, 3).astype(int), 1 if organ == 'hair' else SHARE[name], name == 'skin') for organ, _, v, c, i, m, *_ in parts]
    done = pool.map(fewer, jobs, chunksize=8)
    rows, v, i = [], 0, 0
    for (organ, title, _, _, _, _, *more), (small, light, _) in zip(parts, done):
        rows.append([organ, title, v, len(small), i, light.size, *more])
        v, i = v + len(small), i + light.size
    source = np.concatenate([s + p[2] for p, (_, _, s) in zip(parts, done)])
    text = json.dumps({**head, 'vertices': v, 'indices': i, 'parts': rows}).encode()
    text += b' ' * (-len(text) % 4)
    packed = np.clip(np.round((np.concatenate([p for p, _, _ in done]) - head['origin']) / head['scale']), 0, 65535).astype('<u2')
    whole = [len(text).to_bytes(4, 'little'), text, packed.tobytes(), np.concatenate([f.ravel() for _, f, _ in done]).astype('<u2').tobytes(), *(e[source].tobytes() for e in extras)]
    (OUT / f'light-{name}.bin').write_bytes(gzip.compress(b''.join(whole), 9, mtime=0))
    print(name, len(parts), 'parts,', head['indices'] // 3, 'to', i // 3, 'triangles,', (OUT / f'light-{name}.bin').stat().st_size // 1000, 'kB')


def pictures():
    total = 0
    for path in sorted((OUT / 'textures').glob('*.webp')):
        kind = path.stem.split('-')[-1]
        if path.stem.startswith('light-') or kind not in SIZE:
            continue
        image = Image.open(path)
        image.thumbnail((SIZE[kind], SIZE[kind]), Image.LANCZOS)
        goal = path.with_name(f'light-{path.name}')
        image.save(goal, quality=82, method=6)
        total += goal.stat().st_size
    print('pictures', total // 1000, 'kB')


if __name__ == '__main__':
    if not sys.argv[1:]:
        pictures()
    if SEX == 'female':
        with Pool(4) as pool:
            for name in sys.argv[1:] or SHARE:
                layer(name, pool)
