"""Finds the way for vessels and nerves through her, and shapes what the source body does not have: tubes, bands and soft lumps.

Vessels and nerves run in the gaps between muscles. So each cell of 2 mm gets a price: low in a gap, higher deep inside a muscle, very high in bone. The cheapest way between two landmarks is then close to the real one."""
import pickle
from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi

from parts import CACHE
from solids import LOW, SHAPE

CELL = 2.0
SIZE = (SHAPE[0] // 2, SHAPE[1] // 2, SHAPE[2])
BONES = ('skull', 'teeth', 'larynx', 'cartilage', 'discs', 'spine', 'ribs', 'pelvis', 'femurs', 'legs', 'arms')
SOFT = {'lungs': 25, 'heart': 40, 'trachea': 40, 'bronchi': 15, 'esophagus': 25, 'brain': 25, 'brainstem': 40, 'eyes': 60, 'liver': 15, 'stomach': 15, 'spleen': 20,
        'kidneys': 25, 'bowel': 8, 'bladder': 25, 'uterus': 20, 'cervix': 20, 'vagina': 25, 'rectum': 15, 'urethra': 20, 'ovaries': 6, 'pancreas': 6, 'arteries': 12, 'veins': 12}


@lru_cache
def solids():
    """Every part that does not come from here."""
    return [p for p in pickle.load(open(CACHE / 'solids.pkl', 'rb')) if not str(p[0]).startswith('extra')]


def unpack(part):
    _, _, _, first, shape, bits = part
    return np.array(first), np.unpackbits(bits, count=int(np.prod(shape))).reshape(shape).astype(bool)


def coarse(part, share):
    first, mask = unpack(part)
    before, n = first[:2] % 2, np.array(mask.shape[:2])
    mask = np.pad(mask, [(before[0], (before[0] + n[0]) % 2), (before[1], (before[1] + n[1]) % 2), (0, 0)])
    a, b, c = mask.shape
    mask = mask.reshape(a // 2, 2, b // 2, 2, c).mean((1, 3)) > share
    at = (*(first[:2] // 2), first[2])
    box = tuple(slice(int(s), min(int(s) + m, size)) for s, m, size in zip(at, mask.shape, SIZE))
    return box, mask[tuple(slice(0, b.stop - b.start) for b in box)]


def look(field, points):
    return ndi.map_coordinates(field, ((np.asarray(points, float) - LOW) / CELL - 0.5).T, order=1, mode='nearest')


@lru_cache
def ground():
    """The price of each cell for something deep and for something just under the skin, and how far each cell is from bone."""
    saved = CACHE / 'ways.npz'
    if saved.exists() and saved.stat().st_mtime > (CACHE / 'solids.pkl').stat().st_mtime:
        kept = np.load(saved)
        return kept['deep'], kept['shallow'], kept['bone']
    from place import CELL as WIDE, CORNER, depth
    bone, flesh, price = np.zeros(SIZE, bool), np.zeros(SIZE, np.float32), np.ones(SIZE, np.float32)
    for part in solids():
        kind = part[2]
        if kind in BONES:
            box, mask = coarse(part, 0.2)
            bone[box] |= mask
        elif kind in ('muscle', 'tendons'):
            box, mask = coarse(part, 0.45)
            d = ndi.distance_transform_edt(np.pad(mask, 1))[1:-1, 1:-1, 1:-1] * CELL
            flesh[box] = np.maximum(flesh[box], d)
        elif kind in SOFT:
            box, mask = coarse(part, 0.4)
            price[box][mask] = SOFT[kind]
    away = (ndi.distance_transform_edt(~bone) * CELL).astype(np.float32)
    grid = np.stack(np.meshgrid(*[np.arange(n) for n in SIZE], indexing='ij', copy=False)).astype(np.float32)
    under = np.empty(SIZE, np.float32)
    for k in range(0, SIZE[2], 80):
        part = grid[:, :, :, k:k + 80]
        at = [((part[i] + 0.5) * CELL + LOW[i] - CORNER[i]) / WIDE - 0.5 for i in range(3)]
        under[:, :, k:k + 80] = ndi.map_coordinates(depth(False)[0], at, order=1, mode='nearest')
    full = (flesh > 0) | bone | (price > 1)
    # Fat between the muscles counts as a gap. Fat under the skin does not, unless something is meant to run there.
    outer = (ndi.distance_transform_edt(~full) * CELL > 4) & (under < 30)
    edge = np.where(under < 2.5, 150.0, 0) + np.clip(6 - under, 0, 6) * 2
    hard = np.where(bone, 70.0, 0) + np.clip(5 - away, 0, 5) * 1.2
    deep = price + np.minimum(flesh, 10) * 0.6 + outer * 5 + edge + hard
    shallow = price + (flesh > 0) * 9 + np.minimum(np.abs(under - 5.5), 25) * 0.8 + np.where(under < 2.5, 60.0, 0) + hard
    np.savez(saved, deep=deep.astype(np.float32), shallow=shallow.astype(np.float32), bone=away)
    return deep.astype(np.float32), shallow.astype(np.float32), away


class Net:
    """Lays one side of the body. Everything is described as on her left and mirrored for the right."""

    def __init__(self, side):
        self.side, self.taken, self.made = side, np.zeros(SIZE, np.float32), {}

    def true(self, points):
        return np.asarray(points, float) * [self.side, 1, 1]

    def snap(self, point, price, reach):
        i = ((point - LOW) / CELL).astype(int)
        r = int(np.ceil(reach / CELL))
        a = np.clip(i - r, 0, np.array(SIZE) - 1)
        part = price[tuple(slice(p, q) for p, q in zip(a, i + r + 1))]
        d = np.linalg.norm(np.stack(np.meshgrid(*[np.arange(n) for n in part.shape], indexing='ij'), -1) + a - i, axis=-1) * CELL
        best = np.unravel_index(np.argmin(np.where(d <= reach, part + (0.12 if reach > 20 else 0.5) * d, np.inf)), part.shape)
        return LOW + (np.array(best) + a + 0.5) * CELL

    def way(self, stops, skin=False, loose=7.0, hold=(True, True)):
        """The cheapest way past all stops. A stop may move a little, so that it does not end up inside a muscle."""
        from skimage.graph import route_through_array
        price = ground()[int(skin)] + self.taken
        stops = self.true(stops)
        loose = max(loose, 24.0) if skin else loose
        near = [p if (i == 0 and hold[0]) or (i == len(stops) - 1 and hold[1]) else self.snap(p, price, loose) for i, p in enumerate(stops)]
        out = [near[0]]
        for a, b in zip(near[:-1], near[1:]):
            i, j = ((np.array([a, b]) - LOW) / CELL).astype(int)
            low = np.maximum(0, np.minimum(i, j) - 12)
            high = np.minimum(SIZE, np.maximum(i, j) + 13)
            steps, _ = route_through_array(price[tuple(slice(p, q) for p, q in zip(low, high))], i - low, j - low, geometric=True)
            out += list(LOW + (np.array(steps)[1:-1] + low + 0.5) * CELL) + [b]
        return settle(np.array(out))

    def lay(self, title, points, r0, r1=None, kind=None, take=True):
        """Keeps a line and marks its place as taken, so that the next one runs beside it. The points are in her own frame."""
        from place import tuck
        r1 = r0 if r1 is None else r1
        points = tuck(np.asarray(points, float), 2.2 + r0, 6.0 + r0)
        points = ease(points, 1.5)
        self.made.setdefault((kind, title), []).append((points, r0, r1))
        if take:
            for p in resample(points, 3.0)[2:-2]:
                r = r0 + 2.2
                a, b = np.floor((p - r - LOW) / CELL).astype(int), np.ceil((p + r - LOW) / CELL).astype(int)
                box = tuple(slice(max(0, i), j) for i, j in zip(a, b))
                g = np.stack(np.meshgrid(*[np.arange(s.start, s.stop) for s in box], indexing='ij'), -1)
                hit = np.linalg.norm(LOW + (g + 0.5) * CELL - p, axis=-1) < r
                part = self.taken[box]
                part[hit[:part.shape[0], :part.shape[1], :part.shape[2]]] = 14
        return points * [self.side, 1, 1]

    def run(self, title, stops, r0, r1=None, kind=None, skin=False, straight=False, hold=(True, True), loose=7.0, keep=True):
        """Finds a way and lays it. Gives back the line as on her left, so that branches can start from it."""
        points = curve(self.true(stops)) if straight else self.way(stops, skin, loose, hold)
        return self.lay(title, points, r0, r1, kind) if keep else points * [self.side, 1, 1]


def settle(line):
    """Evens out the small zigzags of a way through cells, and keeps it clear of bone while it does so."""
    away = ground()[2]
    long = np.linalg.norm(np.diff(line, axis=0), axis=1).sum()
    amount = np.clip(long / 22, 3.0, 9.0)
    for _ in range(3):
        line = ease(line, amount)
        for _ in range(4):
            d = look(away, line)
            slope = np.stack([look(away, line + e) - look(away, line - e) for e in np.eye(3) * 1.5], 1)
            slope /= np.maximum(0.5, np.linalg.norm(slope, axis=1))[:, None]
            push = np.clip(3.0 - d, 0, 1.5)
            push[[0, -1]] = 0
            line = line + push[:, None] * slope
    return ease(line, 3.0)


def resample(points, step):
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])
    t = np.linspace(0, d[-1], max(3, int(np.ceil(d[-1] / step)) + 1))
    return np.stack([np.interp(t, d, points[:, i]) for i in range(3)], 1)


def ease(points, amount):
    """Rounds off a line but keeps its ends."""
    line = resample(points, 1.5)
    s = min(amount / 1.5, len(line) / 6)
    start, end = line[0], line[-1]
    t = np.linspace(0, 1, len(line))[:, None]
    base = start + t * (end - start)
    pad = int(4 * s) + 1
    rest = line - base
    rest = np.concatenate([-rest[1:pad + 1][::-1], rest, -rest[-pad - 1:-1][::-1]])
    return base + ndi.gaussian_filter1d(rest, s, axis=0)[len(rest) // 2 - len(line) // 2:][:len(line)] if len(line) > 2 * pad else base + ndi.gaussian_filter1d(line - base, s, axis=0, mode='nearest')


def curve(stops):
    from scipy.interpolate import PchipInterpolator
    stops = np.asarray(stops, float)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(stops, axis=0), axis=1) ** 0.5 + 1e-6)])
    return ease(PchipInterpolator(d, stops)(np.linspace(0, d[-1], 12 * len(stops))), 3.0)


def nearest(line, z=None, point=None):
    """The place on a line at a height, or closest to a point."""
    line = np.asarray(line)
    return line[np.abs(line[:, 2] - z).argmin() if point is None else np.linalg.norm(line - point, axis=1).argmin()]


def sweep(points, wide, thick=None, up=None, around=None, step=None):
    """A closed tube along a line. With a second size and a direction it is a flat band."""
    wide = np.asarray(wide, float)
    size = float(np.max(wide))
    line = resample(points, step or np.clip(2.6 * size, 2.0, 5.0))
    n = len(line)
    grow = lambda v: np.interp(np.linspace(0, 1, n), np.linspace(0, 1, np.size(v)), np.atleast_1d(v))
    w = grow(wide)
    h = w if thick is None else grow(np.asarray(thick, float))
    along = np.gradient(line, axis=0)
    along /= np.maximum(1e-9, np.linalg.norm(along, axis=1))[:, None]
    if up is None:
        side = np.empty_like(line)
        v = np.cross(along[0], [0.3, 0.9, 0.2] if abs(along[0][1]) < 0.8 else [1.0, 0, 0])
        for i in range(n):
            v = v - along[i] * (v @ along[i])
            v /= np.linalg.norm(v)
            side[i] = v
    else:
        up = np.stack([grow(np.asarray(up)[:, i]) for i in range(3)], 1) if np.ndim(up) == 2 else np.tile(up, (n, 1))
        side = np.cross(along, up)
        side /= np.maximum(1e-9, np.linalg.norm(side, axis=1))[:, None]
    other = np.cross(side, along)
    m = around or (7 if size < 1.3 else 9 if size < 2.6 else 12)
    a = np.linspace(0, 2 * np.pi, m, endpoint=False)
    c, s = np.cos(a), np.sin(a)
    if thick is not None:
        c, s = np.sign(c) * np.abs(c) ** 0.7, np.sign(s) * np.abs(s) ** 0.7
    rings = line[:, None] + side[:, None] * (w[:, None] * c)[..., None] + other[:, None] * (h[:, None] * s)[..., None]
    p, q = rings[:-1], rings[1:]
    r = lambda v: np.roll(v, -1, 1)
    out = [np.stack([p, r(p), q], 2).reshape(-1, 3, 3), np.stack([r(p), r(q), q], 2).reshape(-1, 3, 3)]
    for ring, center, flip in ((rings[0], line[0], True), (rings[-1], line[-1], False)):
        cap = np.stack([np.tile(center, (m, 1)), ring, np.roll(ring, -1, 0)], 1)
        out.append(cap[:, ::-1] if flip else cap)
    return np.concatenate(out)


class Room:
    """A box of 1 mm cells (or finer) in which soft parts are shaped around what is already there."""

    def __init__(self, low, high, step=1.0):
        self.low, self.step = np.array(low, float), step
        self.shape = tuple(np.ceil((np.array(high) - low) / step).astype(int))
        self.points = self.low + (np.stack(np.meshgrid(*[np.arange(n) for n in self.shape], indexing='ij'), -1) + 0.5) * step

    def solid(self, want):
        out = np.zeros(self.shape, bool)
        size = np.array([1.0, 1.0, 2.0])
        for part in solids():
            if not want(part[1], part[2]):
                continue
            first = np.array(part[3])
            a, b = LOW + first * size, LOW + (first + part[4]) * size
            if (b < self.low).any() or (a > self.low + np.array(self.shape) * self.step).any():
                continue
            mask = unpack(part)[1]
            at = [np.floor((self.low[i] + (np.arange(self.shape[i]) + 0.5) * self.step - a[i]) / size[i]).astype(int) for i in range(3)]
            good = [(q >= 0) & (q < n) for q, n in zip(at, mask.shape)]
            if all(g.any() for g in good):
                out[np.ix_(*good)] |= mask[np.ix_(*[q[g] for q, g in zip(at, good)])]
        return out

    def away(self, want):
        """How far each cell lies outside the parts that are wanted. Negative inside them."""
        mask = want if isinstance(want, np.ndarray) else self.solid(want)
        if not mask.any():
            return np.full(self.shape, 99.0)
        return (ndi.distance_transform_edt(~mask) - ndi.distance_transform_edt(mask)) * self.step

    def under(self):
        from place import CELL as WIDE, CORNER, depth
        return ndi.map_coordinates(depth(False)[0], np.moveaxis((self.points - CORNER) / WIDE - 0.5, -1, 0), order=1, mode='nearest')

    def mesh(self, field, soft=0.8, whole=True):
        """The surface around everything below zero."""
        from skimage import measure
        field = np.pad(np.clip(field, -6, 6), 2, constant_values=6.0)
        field = ndi.gaussian_filter(field, soft / self.step)
        if whole:
            marks, n = ndi.label(field < 0)
            if n > 1:
                size = np.bincount(marks.ravel())[1:]
                field = np.where((marks > 0) & (marks != size.argmax() + 1), 1.0, field)
        if not (field < 0).any():
            raise ValueError('nothing left of this part')
        points, faces, _, _ = measure.marching_cubes(field, 0.0)
        return (self.low + (points - 2 + 0.5) * self.step)[faces]


def ball(points, center, radii):
    """Roughly how far points lie outside an ellipsoid."""
    radii = np.asarray(radii, float)
    q = (points - center) / radii
    r = np.linalg.norm(q, axis=-1)
    return (r - 1) * r / np.maximum(1e-6, np.linalg.norm(q / radii, axis=-1))


def join(a, b, k=3.0):
    """Both shapes, with a soft seam."""
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)
