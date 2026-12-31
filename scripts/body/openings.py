"""The channels that open at the lower ends of the woman's vagina, urethra and rectum.

The numbers are in openings.json. Command-line operations:

    python3 openings.py preview   reads numbers, and writes the three organs for inspection
    python3 openings.py save      reads numbers, keeps them, and puts the three organs into the 3D view

The CT grid samples the vaginal and anal channels at voxel centers."""
import gzip
import hashlib
import json
import os
import sys
from functools import lru_cache
from pathlib import Path

os.environ.setdefault('SEX', 'female')
os.environ.setdefault('VECLIB_MAXIMUM_THREADS', '1')

import numpy as np
from scipy import ndimage as ndi

FILE = Path(__file__).with_name('openings.json')
# The middle of each channel, from just below its organ up: depth and height, then half the width from side to side and from front to back.
LINES = {
    'vagina': [[-110, 780, 3.2, 8], [-110.3, 788, 3.2, 7.8], [-110, 793, 4.2, 6.6], [-108.6, 799, 3.2, 4.7], [-104.8, 812, 3.4, 4.8], [-102.5, 821, 5, 5], [-101.5, 827, 4, 4]],
    'urethra': [[-121.6, 779, 1.5, 1.5], [-118, 802, 1.5, 1.5], [-116, 818, 1.5, 1.5]],
    'rectum': [[-77.5, 784, 2.4, 2.4], [-81.5, 790, 2.4, 2.4], [-86.5, 796, 3.5, 4], [-88, 803, 6.5, 7], [-84.5, 810, 8, 8.5], [-80, 818, 7, 7]],
}
END = {'vagina': 784.5, 'urethra': 783.0, 'rectum': 788.0}  # the height of the lower end of each organ
STEP = {'vagina': 0.6, 'urethra': 0.4, 'rectum': 0.6}
TITLES = {'vagina': 'Vagina', 'urethra': 'Urethra', 'rectum': 'Rectum'}
TRIANGLES = {'vagina': 8000, 'urethra': 3000, 'rectum': 8000}
WALL = 1.3  # the least that stays around a channel, so a wide opening widens the end of its organ
LINING = 2.2  # the wall of the rectum around the model's own anal canal
FLARE = 12.0  # over this length an opening passes into the channel behind it


def values():
    return json.loads(FILE.read_text())['values']


def checked(given):
    """Only numbers within the ranges, and nothing else."""
    ranges = json.loads(FILE.read_text())['ranges']
    out = {}
    for key, sliders in ranges.items():
        out[key] = {}
        for name, (low, high) in sliders.items():
            value = given[key][name]
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
                raise SystemExit(f'{TITLES[key]}: {name} has to be from {low} to {high} {"%" if name == "open" else "mm"}.')
            out[key][name] = value
    return out


def moved(key, v, height):
    """How far the lower end of an organ moves back at a height. It fades out over 20 mm."""
    return v['move'] * (1 - smooth(0, 20, height - END[key]))


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def channel(key, v, points):
    """How far points lie outside the channel, and how far above the lower end of the organ, in mm."""
    from scipy.interpolate import PchipInterpolator
    from scipy.spatial import cKDTree
    stops = np.array(LINES[key], float)
    along = np.append(0, np.cumsum(np.hypot(*np.diff(stops[:, :2], axis=0).T)))
    s = np.arange(0, along[-1], 0.25)
    line = PchipInterpolator(along, stops)(s)
    s -= np.interp(END[key], line[:, 1], s)
    much = 1 - smooth(0, FLARE, s)
    line[:, 2:] += much[:, None] * (np.array([v['across'], v['long']]) / 2 - line[:, 2:])
    line[:, 2:] *= v.get('open', 100) / 100
    line[:, 0] += moved(key, v, line[:, 1])
    line, s = line[s <= v['depth']], s[s <= v['depth']]
    way = np.gradient(line[:, :2], axis=0)
    way /= np.linalg.norm(way, axis=1)[:, None]
    near = cKDTree(line[:, :2]).query(points[:, 1:], workers=4)[1]
    off = points[:, 1:] - line[near, :2]
    back = off[:, 0] * way[near, 1] - off[:, 1] * way[near, 0]
    past = (off * way[near]).sum(1)
    wide = line[near, 2:]
    r = np.sqrt((points[:, 0] / wide[:, 0]) ** 2 + (back / wide[:, 1]) ** 2 + (past / wide.min(1)) ** 2)
    first = np.argmin(np.abs(s))
    return (r - 1) * wide.min(1), (points[:, 1:] - line[first, :2]) @ way[first]


def apply_air(organ, material, given):
    """Only change material inside the corresponding organ in the original CT grid."""
    from solids import LOW, STEP as spacing
    from tissues import ORGAN, MATERIAL
    box = tuple(slice(a, b) for a, b in zip(
        np.floor(([-14, -140, 766] - LOW) / spacing).astype(int),
        np.ceil(([14, -52, 844] - LOW) / spacing).astype(int)))
    origin = LOW + spacing * [s.start for s in box]
    for key in ('vagina', 'rectum'):
        v = given[key]
        if v['open'] == 0:
            continue
        cells = np.argwhere(organ[box] == ORGAN[key])
        outside, _ = channel(key, v, origin + (cells + 0.5) * spacing)
        material[box][tuple(cells[outside < 0].T)] = MATERIAL['air']


def filled(key):
    from parts import named, triangles
    return triangles(named('rectum')[0] if key == 'rectum' else Path(key), True)


def field(key, corners=None):
    """How far each cell lies outside the filled organ. This is kept, so the editor answers fast."""
    from parts import CACHE
    file = CACHE / f'openings-{key}.npz'
    if corners is None and file.exists():
        kept = np.load(file)
        return kept['low'], kept['field']
    corners = (filled(key) if corners is None else corners).astype(np.float64)
    mark = hashlib.sha1(corners.tobytes()).hexdigest()
    if file.exists():
        kept = np.load(file)
        if str(kept['mark']) == mark:
            return kept['low'], kept['field']
    from solids import crossings
    points, step = corners.reshape(-1, 3), STEP[key]
    # Room for an opening that is wider than its organ.
    low = points.min(0) - [12, 12, 3]
    shape = tuple(int(n) for n in np.ceil((points.max(0) + [12, 12, 3] - low) / step))
    solid = np.logical_xor.accumulate(crossings(corners, low, np.full(3, step), shape), 1)
    away = ndi.distance_transform_edt(~solid) - ndi.distance_transform_edt(solid)
    away = (ndi.gaussian_filter(away, 1.0) * step).astype(np.float32)
    part = file.with_name(f'{file.stem}-{os.getpid()}.npz')
    np.savez(part, low=low, field=away, mark=mark)
    part.replace(file)
    return low, away


def opened(key, v, corners=None):
    """The organ with its channel, as a field over cells."""
    low, away = field(key, corners)
    step, out = STEP[key], away.copy()
    # The whole lower end moves, and then the channel is cut.
    for k, far in enumerate(moved(key, v, low[2] + (np.arange(out.shape[2]) + 0.5) * step) / step):
        if abs(far) > 1e-6:
            out[:, :, k] = ndi.shift(out[:, :, k], (0, far), order=1, mode='nearest')
    if key == 'rectum' and v['open']:
        return lined(low, out, v)
    if v.get('open') == 0:
        return low, out
    # Only cells near the channel can change.
    top = min(out.shape[2], int((LINES[key][-1][1] + 12 - low[2]) / step))
    cells = np.stack(np.meshgrid(*[np.arange(n) for n in (*out.shape[:2], top)], indexing='ij'), -1).reshape(-1, 3)
    outside, above = (a.reshape(*out.shape[:2], top) for a in channel(key, v, low + (cells + 0.5) * step))
    wall = np.maximum(outside - WALL, -above)
    out[:, :, :top] = np.maximum(np.minimum(out[:, :, :top], wall), -outside)
    return low, out


@lru_cache
def anus():
    """The model's own anal canal, on a grid: how deep each cell lies in her flesh, which is negative in the open air."""
    import panam
    import truth
    from human import split
    from solids import crossings
    model = panam.load()
    corners = panam.placed(model)[0]['body'][split(model['body_quads'][truth.keep(model)])]
    step = STEP['rectum']
    low, shape = np.array([-30.0, -112.0, 770.0]), (100, 520, 128)
    # Seen from behind, so that the canal comes before the vagina.
    corners = np.stack([corners[..., 0], 2 * low[1] + shape[1] * step - corners[..., 1], corners[..., 2]], -1)
    near = (corners.max(1) > low).all(1) & (corners.min(1) < low + np.array(shape) * step).all(1)
    flesh = np.logical_xor.accumulate(crossings(corners[near].astype(np.float64), low, np.full(3, step), shape), 1)[:, ::-1]
    deep = ndi.distance_transform_edt(flesh) - ndi.distance_transform_edt(~flesh)
    return low, ndi.gaussian_filter(deep, 0.7) * step


def lined(low, away, v):
    """The lower end of the rectum is a wall around the model's own canal. It ends at the skin, and nothing of it lies in the open."""
    step = STEP['rectum']
    start, deep = anus()
    cells = np.stack(np.meshgrid(*[np.arange(n) for n in deep.shape], indexing='ij'), -1).reshape(-1, 3)
    outside, above = (a.reshape(deep.shape) for a in channel('rectum', v, start + (cells + 0.5) * step))
    # Near the opening it is narrow, so the skin around it does not count as part of it.
    canal = (deep < 0) & (above > 2.5) & (outside < np.minimum(1 + 0.8 * above, 9))
    # Only the air that is joined to the opening counts.
    canal = ndi.binary_propagation(canal & (np.abs(outside) < 1.5) & (above < 12), mask=canal)
    wall = np.maximum((ndi.distance_transform_edt(~canal) * step) - LINING, -above)
    at = np.stack(np.meshgrid(*[np.arange(n) for n in away.shape], indexing='ij')).reshape(3, -1) * 1.0
    at += ((low - start) / step)[:, None]
    near = np.flatnonzero((at > 1).all(0) & (at < np.array(deep.shape)[:, None] - 2).all(0))
    look = lambda field_: ndi.map_coordinates(field_, at[:, near], order=1)
    flat = away.ravel()
    flat[near] = np.maximum(np.minimum(flat[near], look(wall)), 0.3 - look(deep))
    return low, flat.reshape(away.shape)


def eased(low, away, others):
    """The wall of the vagina gives way where the urethra and the rectum lie against it."""
    near = np.argwhere(away < 1.0)
    for key, (start, field_) in others.items():
        at = (low + (near + 0.5) * STEP['vagina'] - start) / STEP[key] - 0.5
        there = ndi.map_coordinates(field_, at.T, order=1, cval=6.0)
        spot = tuple(near.T)
        away[spot] = np.maximum(away[spot], 0.2 - there)
    return low, away


def surface(key, low, away):
    from skimage.measure import marching_cubes
    points, faces, _, _ = marching_cubes(np.pad(away, 1, constant_values=6.0), 0.0)
    return low + (points - 0.5) * STEP[key], faces


def hollow(key, corners):
    """Triangles of a filled organ with its channel bored into it."""
    given = values()
    shape = opened(key, given[key], corners)
    if key == 'vagina':
        shape = eased(*shape, {k: opened(k, given[k]) for k in ('urethra', 'rectum')})
    points, faces = surface(key, *shape)
    return points[faces]


def light(key, points, faces):
    from export import outward, relax, simplify
    points, faces = simplify(relax(points, faces, 1), faces, TRIANGLES[key])
    return points, outward(points, faces)


def made(given):
    """The three organs, and how deep each reaches into another one."""
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(3) as pool:
        fields = dict(zip(LINES, pool.map(lambda k: opened(k, given[k]), LINES)))
    fields['vagina'] = eased(*fields['vagina'], {k: fields[k] for k in ('urethra', 'rectum')})
    meshes, touching = {}, []
    for key in LINES:
        meshes[key] = light(key, *surface(key, *fields[key]))
    for a, b in (('vagina', 'urethra'), ('vagina', 'rectum')):
        low, away = fields[b]
        at = ((meshes[a][0] - low) / STEP[b] - 0.5).T
        deep = -float(ndi.map_coordinates(away, at, order=1, cval=6.0).min())
        # Less than the size of a cell is only the walls lying against each other.
        if deep > STEP['rectum']:
            touching.append([a, b, round(deep, 1)])
    return meshes, touching


def shown(points):
    """In cm, as the app has it."""
    from export import CENTER, SIZE
    return (points - CENTER) / 10 * SIZE


def replace(meshes):
    """Puts the three organs into the layer of organs. Every other part stays as it is."""
    from export import OUT
    file = OUT / 'organs.bin'
    blob = gzip.decompress(file.read_bytes())
    n = int.from_bytes(blob[:4], 'little')
    meta, start = json.loads(blob[4:4 + n]), 4 + n
    count = meta['vertices']
    points = np.frombuffer(blob, '<u2', count * 3, start).reshape(-1, 3)
    faces = np.frombuffer(blob, '<u2', meta['indices'], start + count * 6)
    low, scale = np.array(meta['origin']), meta['scale']
    keys = {title: key for key, title in TITLES.items()}
    if sorted(p[1] for p in meta['parts'] if p[1] in keys) != sorted(keys):
        raise SystemExit('The organs in the 3D view are not as expected. Run export.py organs first.')
    # The whole layer shares one range of numbers. It only changes if an organ now reaches past it.
    fresh = np.concatenate([shown(p) for p, _ in meshes.values()])
    if ((fresh - low) / scale).min() < 0 or ((fresh - low) / scale).max() > 65535:
        real = points * scale + low
        low = np.minimum(low, fresh.min(0) - 0.3).round(5)
        scale = float((np.maximum(real.max(0), fresh.max(0)) - low).max() / 65535)
        points = np.round((real - low) / scale).astype('<u2')
        meta.update(origin=low.tolist(), scale=scale)
    parts, spots, corners, v, i = [], [], [], 0, 0
    for organ, title, first, many, at, size in meta['parts']:
        p, f = points[first:first + many], faces[at:at + size]
        if title in keys:
            p, f = meshes[keys[title]]
            p, f = np.round((shown(p) - low) / scale).astype('<u2'), f.astype('<u2').ravel()
        parts.append([organ, title, v, len(p), i, len(f)])
        spots.append(p)
        corners.append(f)
        v, i = v + len(p), i + len(f)
    head = json.dumps({**meta, 'vertices': v, 'indices': i, 'parts': parts}).encode()
    head += b' ' * (-(len(head) + 4) % 4)
    data = gzip.compress(b''.join([len(head).to_bytes(4, 'little'), head, np.concatenate(spots).tobytes(), np.concatenate(corners).tobytes()]), 9, mtime=0)
    part = file.with_suffix('.part')
    part.write_bytes(data)
    part.replace(file)


if __name__ == '__main__':
    stage = sys.argv[1]
    given = checked(json.load(sys.stdin))
    meshes, touching = made(given)
    if stage == 'save':
        from export import grid_file, CACHE
        with np.load(CACHE / 'tissues.npz') as tissue:
            grid_file(tissue, given)
        replace(meshes)
        import vessel_grid
        vessel_grid.main()
        kept = json.loads(FILE.read_text())
        row = lambda d: '{ ' + ', '.join(f'"{k}": {json.dumps(x)}' for k, x in d.items()) + ' }'
        block = lambda d: '{\n' + ',\n'.join(f'  "{k}": {row(x)}' for k, x in d.items()) + '\n }'
        FILE.write_text(f'{{\n "about": {json.dumps(kept["about"])},\n "ranges": {block(kept["ranges"])},\n "values": {block(given)}\n}}\n')
    else:
        json.dump(dict(touching=touching, organs={k: dict(points=shown(p).round(4).ravel().tolist(), faces=f.ravel().tolist()) for k, (p, f) in meshes.items()}), sys.stdout)
