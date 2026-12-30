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
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import Delaunay, cKDTree

ROOT = Path(__file__).resolve().parents[2]
WHOLE = ROOT / '.cache/body/male/full'
OUT = ROOT / 'src/body/data/male'
# Heights in cm above the soles. This keeps the hip bones and the upper thighs, and ends just under the ribs. Also in src/body/model/anatomy.ts.
LOW, HIGH = 70.0, 109.0
SKIN = ('torso', 'groin', 'legs', 'curls')
# The middle color of the woman's skin around the hips, and the brown of her nipple: its darker part, made as much darker than the hips as it is than her breast.
HER_SKIN, HER_NIPPLE = (174, 127, 107), (125, 80, 69)
# The glans is as dark as the skin around it, but pinker.
GLANS = (136, 74, 76)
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


def without_hands(points, faces, trunk):
    """The fat of each side is one piece. Once it is cut, the hands and forearms are no longer joined to the hips, so they can be left out."""
    sides = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]]])
    _, lump = connected_components(coo_matrix((np.ones(len(sides)), sides.T), (len(points),) * 2), directed=False)
    good = np.array([trunk(points[lump == k, :3]) > 0.5 for k in range(lump.max() + 1)])
    used, small = np.unique(faces[good[lump[faces[:, 0]]]], return_inverse=True)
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
        if piece and organ == 'fat':
            piece = without_hands(*piece, trunk)
        # The muscles of the hands and forearms hang beside the hips.
        if piece and (skin or trunk(piece[0][:, :3]) > 0.5):
            pieces.append((organ, title, *texture, *piece))
    return pieces, skin, fibers


def own_glans(points, faces, skin):
    """Makes the model's own glans the outside of this organ, with its slit and its place in the picture of the groin.

    The skin of the glans ends early underneath and is open behind. There the solid that erectile.py makes goes on, and a strip joins the two."""
    around, sides = skin
    size = 2048
    # The mask is 0.4 just outside the patch and more inside it.
    mask = glans(size) > 0.41
    spot = around[:, 3:5][sides].mean(1)
    sides = sides[mask[np.clip(((1 - spot[:, 1]) * size).astype(int), 0, size - 1), np.clip((spot[:, 0] * size).astype(int), 0, size - 1)]]
    used, front = np.unique(sides, return_inverse=True)
    front, shell = front.reshape(-1, 3), around[used]
    # It lies a hair under the skin, so that the two never flicker where both are seen.
    outer = shell[:, :3] - 0.03 * shell[:, 5:8] / np.maximum(np.linalg.norm(shell[:, 5:8], axis=1), 1e-9)[:, None]
    edges = np.concatenate([front[:, [0, 1]], front[:, [1, 2]], front[:, [2, 0]]])
    _, index, count = np.unique(np.sort(edges, 1), axis=0, return_inverse=True, return_counts=True)
    rim = edges[count[index.ravel()] == 1]
    # Right behind this skin the solid sinks deeper, more and more away from the rim, so it never shows through.
    steps = np.array([(a, b, 5 - a - b) for a in range(6) for b in range(6 - a)]) / 5
    places = np.einsum('sk,tkj->tsj', steps, shell[front]).reshape(-1, 8)
    far, near = cKDTree(places[:, :3]).query(points)
    edge = cKDTree(outer[np.unique(rim)]).query(places[near, :3])[0]
    way = places[near, 5:8] / np.maximum(np.linalg.norm(places[near, 5:8], axis=1), 1e-9)[:, None]
    points = points - way * (0.16 * np.clip((edge - 0.04) / 0.25, 0, 1) * np.clip((0.35 - far) / 0.15, 0, 1))[:, None]
    back = faces + len(outer)
    # The strip runs from the rim into the solid. Its inner edge is evened out, since the solid's own points lie unevenly.
    ends, order = np.unique(rim, return_inverse=True)
    goal = points[cKDTree(points).query(outer[ends])[1]] - outer[ends]
    beside = cKDTree(outer[ends]).query(outer[ends], k=15)[1]
    for _ in range(3):
        goal = goal[beside].mean(1)
    inner = len(outer) + len(points)
    (a, b), (c, d) = rim.T, order.reshape(-1, 2).T + inner
    strip = np.concatenate([np.stack([b, a, c], 1), np.stack([b, c, d], 1)])
    print('glans', len(front), 'triangles of the model,', len(back), 'behind it, and a strip at most', round(float(np.linalg.norm(goal, axis=1).max() * 10), 1), 'mm wide')
    return np.concatenate([outer, points, outer[ends] + goal]), np.concatenate([front, back, strip]), np.concatenate([shell[:, 3:5], places[near, 3:5], shell[ends, 3:5]])


def write(name, pieces, skin, fibers, pictures={}):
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
    # Single parts can carry a picture as well: which part, which picture, and where each of its points lies in it.
    meta['pictures'] = []
    for part, (texture, uv) in pictures.items():
        size = float(np.ptp(uv, 0).max() / 65535)
        meta['pictures'].append([part, texture, *uv.min(0).round(6).tolist(), size])
        arrays.append(packed((uv - uv.min(0)) / size))
    if not pictures:
        del meta['pictures']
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


def light(image):
    return (np.asarray(image, float) / 255) ** 2.2


def evened(image, mine, goal, wide, strength=1.0):
    """Gives one part of a picture the same color everywhere. Only the slow changes of color are taken out, so pores, veins and creases stay.

    `mine` says how much each spot belongs to the part, and `wide` is how far a change must reach to count as slow, in eighths of a pixel."""
    bright, weight = light(image), mine.astype(float)
    small = lambda v: v[:v.shape[0] // 8 * 8, :v.shape[1] // 8 * 8].reshape(v.shape[0] // 8, 8, v.shape[1] // 8, 8).mean((1, 3))
    around = ndi.gaussian_filter(small(weight), wide) + 1e-6
    out = np.empty_like(bright)
    for k in range(3):
        middle = np.average(bright[..., k][::7], weights=weight[::7])
        slow = (ndi.gaussian_filter(small(bright[..., k] * weight), wide) + 1e-6 * middle) / around
        slow = ndi.zoom(slow, 8, order=1, grid_mode=True, mode='nearest')
        out[..., k] = bright[..., k] * light(goal[k]) / (slow ** strength * middle ** (1 - strength))
    return out


def glans(size):
    """Where the picture of the groin shows the glans, which has a patch of its own there. Its edge fades over a few pixels."""
    model = np.load(ROOT / '.cache/Jason/jason.npz')
    rows = model['body_material'] == model['body_materials'].tolist().index('Jason Penis')
    uv = model['body_uv Dicktator UVs v2'][model['body_maps'][rows]]
    _, at = np.unique(np.round(uv.reshape(-1, 2) * 20000).astype(int), axis=0, return_inverse=True)
    at = at.reshape(-1, 4)
    sides = np.concatenate([at[:, [0, 1]], at[:, [1, 2]], at[:, [2, 3]]])
    _, patch = connected_components(coo_matrix((np.ones(len(sides)), sides.T), (at.max() + 1,) * 2), directed=False)
    patch = patch[at[:, 0]]
    # The patch that holds the point furthest forward.
    front = model['body_points'][model['body_quads'][rows]].mean(1)[:, 1].argmin()
    mask = Image.new('L', (size, size))
    draw = ImageDraw.Draw(mask)
    for q in uv[patch == patch[front]]:
        draw.polygon([(u * size, (1 - v) * size) for u, v in q], 255)
    inside = np.asarray(mask) > 0
    return np.where(ndi.binary_dilation(inside, iterations=6), np.clip(0.4 + ndi.distance_transform_edt(inside) / 30, 0, 1), 0)


def recolored(pictures, used):
    """Gives his body the color of her skin, his genitals the brown of her nipple, and the glans a dark pink."""
    out = {p: evened(pictures[p], used[p], HER_SKIN, 25, 0.85) for p in ('torso', 'legs')}
    # White where the picture of the groin shows the genitals. It fades out into the skin around them.
    groin, size = pictures['groin'], len(pictures['groin'])
    share = np.asarray(Image.open(ROOT / '.cache/Jason/textures/Dicktator_DK_TM.jpg').convert('L').resize((size, size), Image.LANCZOS)) / 255
    pink = glans(size)
    brown = evened(groin, used['groin'] * share * (pink == 0), HER_NIPPLE, 8)
    tip = evened(groin, used['groin'] * (pink > 0), GLANS, 8)
    brown = np.where(pink[..., None] > 0, tip * light(HER_NIPPLE) / light(GLANS), brown)
    own = brown * (1 - pink[..., None]) + tip * pink[..., None]
    skin = evened(groin, used['groin'] * (1 - share), HER_SKIN, 8, 0.85)
    out['groin'] = skin * (1 - share[..., None]) + own * share[..., None]
    return {p: (255 * np.clip(i, 0, 1) ** (1 / 2.2)).astype(np.uint8) for p, i in out.items()}


def textures(pieces):
    """Keeps the pictures of the skin that is left. The rest of each picture is made plain, which takes almost no space."""
    curls = WHOLE / 'textures/curls-color.webp'
    # Without this picture the app paints the hair in one plain color.
    if curls.exists():
        shutil.copy(curls, OUT / 'textures')
    colors, kept = {}, {}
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
            if kind == 'color':
                colors[part], kept[part] = data, keep
                continue
            data[~keep] = data[keep].mean(0)
            Image.fromarray(data).save(OUT / f'textures/{part}-{kind}.webp', quality=92 if kind != 'rough' else 85)
    for part, data in recolored(colors, kept).items():
        data[~kept[part]] = data[kept[part]].mean(0)
        Image.fromarray(data).save(OUT / f'textures/{part}-color.webp', quality=98)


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
    pieces, *kind = surfaces('skin', trunk)
    groin = next((p, f) for *_, texture, p, f in pieces if texture == 'groin')
    for name in ('skeleton', 'muscles', 'organs', 'vessels', 'fat'):
        parts, *rest = surfaces(name, trunk)
        pictures = {}
        for n, (organ, title, p, f) in enumerate(parts):
            if title == 'Glans penis':
                p, f, uv = own_glans(p, f, groin)
                parts[n], pictures[n] = (organ, title, p, f), ('groin', uv)
        write(name, parts, *rest, pictures)
    textures(pieces)
    pieces += [cover(*section(*grid, above), pieces, above) for above in (True, False)]
    write('skin', pieces, *kind)
    print('all', sum(f.stat().st_size for f in OUT.rglob('*') if f.is_file()) // 1024, 'KB')
