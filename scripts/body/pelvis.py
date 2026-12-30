"""Cuts the finished man down to his pelvis, which is the only part of him that the app shows. See docs/body.md.

The other steps write the whole man to .cache/body/male/full. This reads him from there, so it takes seconds to cut him somewhere else."""
import gzip
import json
import os
import re
import shutil
from pathlib import Path

os.environ['SEX'] = 'male'

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from scipy.spatial import Delaunay

ROOT = Path(__file__).resolve().parents[2]
WHOLE = ROOT / '.cache/body/male/full'
OUT = ROOT / 'src/body/data/male'
# Heights in cm above the soles. This keeps the hip bones and the upper thighs, and ends just under the ribs. Also in src/body/model/anatomy.ts.
LOW, HIGH = 70.0, 109.0
SKIN = ('torso', 'groin', 'legs', 'curls')
Image.MAX_IMAGE_PIXELS = None


def opened(name):
    blob = gzip.decompress((WHOLE / f'{name}.bin').read_bytes())
    n = int.from_bytes(blob[:4], 'little')
    return json.loads(blob[4:4 + n]), blob, 4 + n


def saved(name, meta, *arrays):
    text = json.dumps(meta).encode()
    text += b' ' * (-(len(text) + 4) % 4)
    (OUT / f'{name}.bin').write_bytes(gzip.compress(b''.join([len(text).to_bytes(4, 'little'), text, *arrays]), 9, mtime=0))


def tissues():
    """Writes the part of the tissue grid between the two cuts, without the arms. Gives its cells, corner, step and labels."""
    meta, blob, start = opened('tissues')
    (nx, ny, nz), step, origin = meta['size'], np.array(meta['step']), np.array(meta['origin'])
    labels = meta['labels']
    first, last = int(np.floor((LOW - origin[2]) / step[2])), int(np.ceil((HIGH - origin[2]) / step[2]))
    data = np.frombuffer(blob, np.uint8, offset=start)
    cells = np.zeros((last - first, ny * nx), np.uint8)
    for k in range(first, last):
        run, at, i = data[meta['offsets'][k]:meta['offsets'][k + 1]].tolist(), 0, 0
        while i < len(run):
            label, length, shift = run[i], 0, 0
            i += 1
            while True:
                length |= (run[i] & 127) << shift
                shift += 7
                i += 1
                if run[i - 1] < 128:
                    break
            cells[k - first, at:at + length] = label
            at += length
    empty = next(i for i, l in enumerate(labels) if l[0] is None)
    cells = np.where(np.array([l[2] for l in labels], bool)[cells], empty, cells).reshape(-1, ny, nx)
    # Only the trunk and thighs count. A crumb of a hand is left out with the hand.
    loose, _ = ndi.label(cells != empty)
    sizes = np.bincount(loose.ravel())
    sizes[0] = 0
    cells[loose != sizes.argmax()] = empty
    full = cells != empty
    ys, xs = (np.flatnonzero(full.any(axes)) for axes in ((0, 2), (0, 1)))
    y0, y1, x0, x1 = ys[0] - 1, ys[-1] + 2, xs[0] - 1, xs[-1] + 2
    cells = cells[:, y0:y1, x0:x1]
    used, cells = np.unique(cells, return_inverse=True)
    cells = cells.reshape(-1, y1 - y0, x1 - x0).astype(np.uint8)
    labels = [labels[i] for i in used]
    runs, offsets = [], [0]
    for layer in cells:
        row = layer.ravel()
        starts = np.concatenate([[0], np.flatnonzero(np.diff(row)) + 1])
        out = bytearray()
        for label, length in zip(row[starts].tolist(), np.diff(np.append(starts, len(row))).tolist()):
            out.append(label)
            while length > 127:
                out.append(length & 127 | 128)
                length >>= 7
            out.append(length)
        runs.append(bytes(out))
        offsets.append(offsets[-1] + len(out))
    corner = origin + np.array([x0, y0, first]) * step
    saved('tissues', dict(size=[int(x1 - x0), int(y1 - y0), last - first], step=step.tolist(), origin=corner.round(4).tolist(), labels=labels, offsets=offsets), *runs)
    count = np.bincount(cells.ravel(), minlength=len(labels)) * step.prod()
    volume = {}
    for (organ, _, _), v in zip(labels, count):
        volume[organ] = volume.get(organ, 0) + v
    print('cm3', {k: round(float(v), 1) for k, v in volume.items() if k})
    return cells, corner, step, labels


def sliced(points, faces, height, above):
    """Cuts away one side of a surface. The points can carry other numbers after their place, which are blended at the cut. Also gives the edges of the cut."""
    sign = 1 if above else -1
    d = sign * (points[:, 2] - height)
    d[d == 0] = 1e-6
    inside = d[faces] > 0
    many = inside.sum(1)
    out, edges, new, known = [faces[many == 3]], [], [], {}

    def between(a, b):
        key = (min(a, b), max(a, b))
        if key not in known:
            t = d[key[0]] / (d[key[0]] - d[key[1]])
            known[key] = len(points) + len(new)
            new.append(points[key[0]] + t * (points[key[1]] - points[key[0]]))
        return known[key]
    for n in (1, 2):
        rows = np.flatnonzero(many == n)
        # The corner that is alone on its side comes first.
        lone = (inside[rows] == (n == 1)).argmax(1)
        for (a, b, c) in np.take_along_axis(faces[rows], (lone[:, None] + np.arange(3)) % 3, 1).tolist():
            p, q = between(a, b), between(a, c)
            out.append(np.array([[a, p, q]] if n == 1 else [[p, b, c], [p, c, q]]))
            edges.append((p, q))
    points = np.concatenate([points, np.array(new).reshape(-1, points.shape[1])])
    return points, np.concatenate(out), np.array(edges).reshape(-1, 2)


def lid(points, edges, above):
    """A flat lid for the cut through a closed surface, with points of its own so that the edge stays sharp."""
    ring = np.unique(edges)
    flat = points[ring, :2]
    if len(ring) < 3 or np.linalg.matrix_rank(flat - flat[0], tol=1e-4) < 2:
        return None
    faces = Delaunay(flat).simplices
    middle = flat[faces].mean(1)
    a, b = points[edges[:, 0], :2], points[edges[:, 1], :2]
    # A place is inside if a line from it crosses the edge an odd number of times.
    crossed = np.zeros(len(middle), int)
    for (ax, ay), (bx, by) in zip(a, b):
        if ay != by:
            hit = (ay > middle[:, 1]) != (by > middle[:, 1])
            crossed += hit & (middle[:, 0] < ax + (middle[:, 1] - ay) / (by - ay) * (bx - ax))
    faces = faces[crossed % 2 == 1]
    p = flat[faces]
    turn = (p[:, 1, 0] - p[:, 0, 0]) * (p[:, 2, 1] - p[:, 0, 1]) - (p[:, 1, 1] - p[:, 0, 1]) * (p[:, 2, 0] - p[:, 0, 0])
    # The lid looks away from the part that stays.
    wrong = (turn > 0) == above
    faces[wrong] = faces[wrong][:, ::-1]
    return ring, faces


def between_cuts(points, faces, closed):
    if points[:, 2].max() <= LOW or points[:, 2].min() >= HIGH:
        return None
    for height, above in ((LOW, True), (HIGH, False)):
        points, faces, edges = sliced(points, faces, height, above)
        top = closed and len(edges) and lid(points, edges, above)
        if top:
            ring, more = top
            faces = np.concatenate([faces, len(points) + more])
            points = np.concatenate([points, points[ring]])
    if not len(faces):
        return None
    used, small = np.unique(faces, return_inverse=True)
    assert len(used) < 65536
    return points[used], small.reshape(-1, 3)


def surfaces(name, trunk):
    """Cuts one layer of the 3D view. Gives its pieces."""
    meta, blob, start = opened(name)
    v, i = meta['vertices'], meta['indices']
    read = lambda kind, count, at: np.frombuffer(blob, kind, count, at)
    points = read('<u2', v * 3, start).reshape(-1, 3) * meta['scale'] + meta['origin']
    faces = read('<u2', i, start + v * 6).reshape(-1, 3).astype(int)
    after = start + v * 6 + i * 2
    skin, fibers = 'uv' in meta, bool(meta.get('fibers'))
    if skin:
        uv = read('<u2', v * 2, after).reshape(-1, 2) * meta['uv'][2] + meta['uv'][:2]
        points = np.concatenate([points, uv, read('<i2', v * 3, after + v * 4).reshape(-1, 3)], 1)
    if fibers:
        lines = read('<u2', v * 4, after).reshape(-1, 4).astype(float)
        points = np.concatenate([points, lines[:, :3] * meta['scale'] + meta['origin'], lines[:, 3:]], 1)
    pieces = []
    for organ, title, a, n, b, m, *texture in meta['parts']:
        if organ in ('arms', 'ribs', 'eyes') or skin and texture[0] not in SKIN:
            continue
        piece = between_cuts(points[a:a + n].copy(), faces[b // 3:(b + m) // 3], not skin)
        # The muscles of the hands and forearms hang beside the hips.
        if piece and (skin or trunk(piece[0][:, :3]) > 0.5):
            pieces.append((organ, title, *texture, *piece))
    return pieces, skin, fibers


def write(name, pieces, skin, fibers):
    points = np.concatenate([p[-2] for p in pieces])
    low = points[:, :3].min(0)
    if fibers:
        low = np.minimum(low, points[:, 3:6].min(0))
    scale = float(max(np.ptp(points[:, :3], 0).max(), (points[:, :3].max(0) - low).max(), (points[:, 3:6].max(0) - low).max() if fibers else 0) / 65535)
    packed = lambda q: np.clip(np.round(q), 0, 65535).astype('<u2').tobytes()
    parts, v, i = [], 0, 0
    for organ, title, *texture, p, f in pieces:
        parts.append([organ, title, v, len(p), i, f.size, *texture])
        v, i = v + len(p), i + f.size
    meta = dict(origin=low.round(5).tolist(), scale=scale, vertices=v, indices=i, painted=False, parts=parts)
    arrays = [packed((points[:, :3] - low) / scale), np.concatenate([p[-1] for p in pieces]).astype('<u2').tobytes()]
    if skin:
        uv = points[:, 3:5]
        size = float(np.ptp(uv, 0).max() / 65535)
        meta['uv'] = [*uv.min(0).round(6).tolist(), size]
        normals = points[:, 5:8] / np.maximum(np.linalg.norm(points[:, 5:8], axis=1), 1e-9)[:, None]
        arrays += [packed((uv - uv.min(0)) / size), np.round(normals * 32767).astype('<i2').tobytes()]
    if fibers:
        meta['fibers'] = True
        arrays.append(packed(np.concatenate([(points[:, 3:6] - low) / scale, points[:, 6:]], 1)))
    saved(name, meta, *arrays)
    print(name, len(pieces), 'parts', i // 3, 'triangles', (OUT / f'{name}.bin').stat().st_size // 1024, 'KB')


def section(cells, corner, step, labels, above):
    """The cut face of the body: a picture of the tissues there, on a flat piece of skin."""
    text = (ROOT / 'src/body/model/organs.ts').read_text()
    bone = re.search(r"BONE = '#(\w+)'", text)[1]
    tint = {k: c or bone for k, c in re.findall(r"^  (\w+): \{.*?color: (?:'#(\w+)'|BONE)", text, re.M)}
    rgb = lambda c: np.array([int(c[i:i + 2], 16) for i in (0, 2, 4)])
    colors = np.array([[0, 0, 0] if organ is None else rgb('b98a72') if material == 'marrow' else rgb('cfa78c') if material == 'spongiosa'
                       else rgb(tint[organ]) for organ, material, _ in labels], float)
    layer = cells[1 if above else -2]
    solid = np.array([l[0] is not None for l in labels])[layer]
    # The colors run on past the edge, so that no dark line shows there.
    near = ndi.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    image = colors[layer[tuple(near)]]
    grown = np.stack([ndi.zoom(image[..., k], 3, order=1) for k in range(3)], 2)
    grown = np.stack([ndi.gaussian_filter(grown[..., k], 1.2) for k in range(3)], 2)
    grown += np.random.default_rng(2).normal(0, 4, grown.shape[:2])[..., None]
    name = 'section-low' if above else 'section-high'
    Image.fromarray(np.clip(grown, 0, 255).astype(np.uint8)).save(OUT / f'textures/{name}-color.webp', quality=90)
    return name, corner[:2], np.array(layer.shape[::-1]) * step[:2]


def cover(name, low, size, pieces, above):
    """A flat face over the opening of the skin."""
    edges, points = [], []
    height = LOW if above else HIGH
    for *_, texture, p, f in pieces:
        if texture == 'curls':
            continue
        # The edge of the cut is where both ends of a triangle's side lie on it.
        sides = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
        sides = sides[(np.abs(p[sides, 2] - height) < 1e-6).all(1)]
        edges.append(sides + sum(map(len, points)))
        points.append(p)
    points, edges = np.concatenate(points), np.concatenate(edges)
    ring, faces = lid(points, edges, above)
    p = np.zeros((len(ring), 8))
    p[:, :3] = points[ring, :3]
    p[:, 3:5] = (p[:, :2] - low) / size * [1, -1] + [0, 1]
    p[:, 7] = -32767 if above else 32767
    return 'skin', 'Cut face', name, p, faces


def textures(pieces):
    """Keeps the pictures of the skin that is left. The rest of each picture is made plain, which takes almost no space."""
    shutil.copy(WHOLE / 'textures/curls-color.webp', OUT / 'textures')
    for part in SKIN[:3]:
        mask = Image.new('L', (1024, 1024))
        draw = ImageDraw.Draw(mask)
        for *_, texture, p, f in pieces:
            if texture == part:
                uv = p[:, 3:5]
                for t in (np.stack([uv[:, 0], 1 - uv[:, 1]], 1)[f] * 1024):
                    draw.polygon([tuple(q) for q in t], 255)
        used = ndi.binary_dilation(np.asarray(mask) > 0, iterations=6)
        for kind in ('color', 'relief', 'rough'):
            image = Image.open(WHOLE / f'textures/{part}-{kind}.webp').convert('RGB')
            keep = np.asarray(Image.fromarray(used).resize(image.size, Image.NEAREST))
            data = np.asarray(image).copy()
            data[~keep] = data[keep].mean(0)
            Image.fromarray(data).save(OUT / f'textures/{part}-{kind}.webp', quality=92 if kind != 'rough' else 85)


if __name__ == '__main__':
    (OUT / 'textures').mkdir(parents=True, exist_ok=True)
    for old in (OUT / 'textures').glob('*.webp'):
        old.unlink()
    grid = tissues()
    cells, corner, step, labels = grid
    body = ndi.binary_dilation(np.array([l[0] is not None for l in labels])[cells], iterations=3)

    def trunk(points):
        at = ((points - corner) / step).astype(int)[:, ::-1]
        good = ((at >= 0) & (at < body.shape)).all(1)
        return (body[tuple(at[good].T)].sum()) / len(points)
    for name in ('skeleton', 'muscles', 'organs', 'vessels', 'fat'):
        write(name, *surfaces(name, trunk))
    pieces, *kind = surfaces('skin', trunk)
    textures(pieces)
    pieces += [cover(*section(*grid, above), pieces, above) for above in (True, False)]
    write('skin', pieces, *kind)
    print('all', sum(f.stat().st_size for f in OUT.rglob('*') if f.is_file()) // 1024, 'KB')
