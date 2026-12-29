"""Her visible skin itself, for the places that the wrapped body bridges: the armpits and the mouth."""
from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

import panam
import solids
from human import split

FACE = r'zygomaticus|levator (anguli|labii)|depressor|risorius|mentalis|buccinator|orbicularis oris|nasalis'
ARM = r'triceps brachii|biceps brachii|brachialis|brachioradialis|deltoid|anconeus|carpi|pronator|supinator|palmaris|digitorum (superficialis|profundus)|extensor digitorum$|pollicis'
CROSSING = r'latissimus|teres major|(abdominal|sternocostal) part of (left|right) pectoralis'


class Field:
    """How deep points lie under a surface, from a grid of what is inside."""

    def __init__(self, mask, low, step):
        self.low, self.step = low, step
        away = ndi.distance_transform_edt(mask, sampling=step) - ndi.distance_transform_edt(~mask, sampling=step)
        self.depth = ndi.gaussian_filter(away, 1 / np.array(step)).astype(np.float32)
        self.slope = np.gradient(self.depth, *step)

    def __call__(self, points):
        at = ((points - self.low) / self.step - 0.5).T
        inward = np.stack([ndi.map_coordinates(s, at, order=1, mode='nearest') for s in self.slope], 1)
        return ndi.map_coordinates(self.depth, at, order=1, mode='nearest'), inward / np.maximum(0.3, np.linalg.norm(inward, axis=1))[:, None]


def ease(points, field, margin, soft, much):
    """Moves points under the surface. Those that lay furthest out stay closest to it, so that layers keep their order."""
    goal = None
    for _ in range(10):
        d, inward = field(points)
        if goal is None:
            goal = np.where(d < soft, margin + (soft - margin) * np.exp((np.minimum(d, soft) - soft) / (soft - margin)), d)
        points = points + (0.7 * much * np.maximum(0, goal - d))[:, None] * inward
    return points


def keep(model):
    return np.isin(model['body_material'], [i for i, n in enumerate(model['body_materials'].tolist()) if n.startswith(('BODY', 'FACE', 'GENS')) and 'teeth' not in n])


@lru_cache
def body():
    model = panam.load()
    first, mask = solids.solid(panam.placed(model)[0]['body'][split(model['body_quads'][keep(model)])])
    whole = np.zeros(solids.SHAPE, bool)
    whole[tuple(slice(a, a + n) for a, n in zip(first, mask.shape))] = mask
    return whole


def part(low, high):
    a, b = (np.round((np.array(p) - solids.LOW) / solids.STEP).astype(int) for p in (low, high))
    return body()[tuple(slice(i, j) for i, j in zip(a, b))].copy(), solids.LOW + a * solids.STEP


def loops(points, faces, height):
    """The closed outlines of the skin at one height, each as the pairs of points it is made of."""
    d = points[:, 2] - height
    cut = faces[(d[faces].min(1) < 0) & (d[faces].max(1) >= 0)]
    pairs = np.sort(cut[:, [[0, 1], [1, 2], [2, 0]]], axis=2)
    crossed = (d[pairs[..., 0]] < 0) != (d[pairs[..., 1]] < 0)
    pairs = pairs[crossed].reshape(-1, 2)
    edges, index = np.unique(pairs, axis=0, return_inverse=True)
    index = index.reshape(-1, 2)
    a, b = edges.T
    at = points[a] + (points[b] - points[a]) * (d[a] / (d[a] - d[b]))[:, None]
    label = connected_components(coo_matrix((np.ones(len(index)), index.T), shape=(len(edges),) * 2), directed=False)[1]
    return [at[index[label[index[:, 0]] == k]] for k in np.unique(label)]


def fill(outline, low, shape):
    """The cells inside one closed outline."""
    a, b = outline[:, 0, :2] - low[:2], outline[:, 1, :2] - low[:2]
    turns = np.zeros((shape[0], shape[1] + 1), int)
    for (x0, y0), (x1, y1) in zip(a, b):
        if x0 > x1:
            x0, y0, x1, y1 = x1, y1, x0, y0
        rows = np.arange(max(0, int(np.ceil(x0 - 0.5))), min(shape[0], int(np.ceil(x1 - 0.5))))
        if len(rows):
            y = y0 + (rows + 0.5 - x0) / (x1 - x0) * (y1 - y0)
            np.add.at(turns, (rows, np.clip(np.ceil(y - 0.5).astype(int), 0, shape[1])), 1)
    return (np.cumsum(turns, 1)[:, :-1] % 2).astype(bool)


@lru_cache
def armpits():
    """Her trunk and her arms, each on its own. The skin of the arm and of the trunk overlap where they touch, so the overlap is shared out
    between them. The third value is the height at which they join."""
    model = panam.load()
    points, faces = panam.placed(model)[0]['body'], split(model['body_quads'][keep(model)])
    low, shape = np.array([-240.0, -190.0, 1080.0]), (480, 210, 115)
    trunk, arms, joined = np.zeros(shape, bool), np.zeros(shape, bool), []
    for k in range(shape[2]):
        found = [o for o in loops(points, faces, low[2] + 2 * k + 1.01) if np.ptp(o[..., 0]) > 25]
        core = [fill(o, low, shape) for o in found if o[..., 0].min() < 0 < o[..., 0].max()]
        side = [fill(o, low, shape) for o in found if abs(o[..., 0].mean()) > 100]
        trunk[:, :, k] = np.any(core, 0)
        arms[:, :, k] = np.any(side, 0) if side else trunk[:, :, k]
        joined.append(not side)
    first, second = (Field(m, low, (1.0, 1.0, 2.0)) for m in (trunk, arms))
    apart = ~np.array(joined)
    both = trunk & arms & apart
    mine = first.depth >= second.depth
    return Field(trunk & ~(both & ~mine), low, (1.0, 1.0, 2.0)), Field(arms & ~(both & mine), low, (1.0, 1.0, 2.0)), low[2] + 2 * (np.flatnonzero(apart).max() + 1)


@lru_cache
def crease():
    """How far back the fold in front of the armpit reaches. Around it, the deepest spot counts, so that a muscle passes behind the whole fold."""
    trunk, arms, _ = armpits()
    mask = (trunk.depth > 0) | (arms.depth > 0)
    front = np.where(mask.any(1), mask.argmax(1), 0) + trunk.low[1] + 1.0
    return ndi.gaussian_filter(ndi.maximum_filter(front, (13, 5)), (3, 1.5)), trunk.low


def behind_crease(points):
    front, low = crease()
    x, z = np.abs(points[:, 0]), points[:, 2]
    goal = 6.0 + ndi.map_coordinates(front, [points[:, 0] - low[0] - 0.5, (z - low[2]) / 2 - 0.5], order=1, mode='nearest')
    near = (x > 112) & (x < 150) & (z > 1236) & (z < 1290)
    return points + np.stack([0 * x, near * np.clip(goal - points[:, 1], 0, 14), 0 * x], 1)


@lru_cache
def roof():
    """How high the gap between the arm and the trunk reaches, seen from above."""
    trunk, arms, top = armpits()
    air = np.maximum(trunk.depth, arms.depth) < 0.6
    height = trunk.low[2] + 2 * np.arange(air.shape[2]) + 1
    air &= height < 1275
    x, y = (trunk.low[k] + 0.5 + np.arange(air.shape[k]) for k in (0, 1))
    high = np.where(air.any(2), height[air.shape[2] - 1 - air[:, :, ::-1].argmax(2)], 1200.0)
    # In front of and behind the armpit the air goes all the way up. There, muscles pass behind the fold instead.
    high[:, (y < -90) | (y > -30)] = 1200.0
    high[(np.abs(x) < 115) | (np.abs(x) > 142)] = 1200.0
    return ndi.gaussian_filter(np.maximum(ndi.maximum_filter(high, 9), 1200.0), 2), trunk.low


def above_roof(points):
    high, low = roof()
    goal = ndi.map_coordinates(high, [points[:, 0] - low[0] - 0.5, points[:, 1] - low[1] - 0.5], order=1, mode='nearest') + 4.0
    # Points above are squeezed together a little, so that the muscle does not fold.
    z = points[:, 2]
    squeezed = goal + 0.5 * np.maximum(0, z - goal + 14)
    return np.stack([points[:, 0], points[:, 1], np.where((z > 1222) & (z < goal + 14), np.maximum(z, np.minimum(squeezed, goal + 14)), z)], 1)


@lru_cache
def waist():
    mask, low = part([-150, -215, 840], [150, -60, 1200])
    return Field(mask, low, solids.STEP)


@lru_cache
def mouth():
    mask, low = part([-60, -215, 1380], [60, -110, 1480])
    return Field(mask, low, solids.STEP)


@lru_cache
def profile():
    """How far forward her face reaches at each spot, seen from the front."""
    mask, low = part([-60, -215, 1380], [60, -110, 1480])
    front = np.where(mask.any(1), mask.argmax(1), mask.shape[1] - 1) + low[1]
    return ndi.gaussian_filter(ndi.median_filter(front.astype(float), 3), (1.5, 0.8)), low


def lip_front(points):
    front, low = profile()
    return ndi.map_coordinates(front, [(points[:, 0] - low[0]) / solids.STEP[0] - 0.5, (points[:, 2] - low[2]) / solids.STEP[2] - 0.5], order=1, mode='nearest')


@lru_cache
def belly():
    """The front of her belly on a grid of half millimeters: how far forward it reaches, and its bumps and grooves alone (bumps are positive).
    The fine part comes from the relief that the artist painted into the skin texture."""
    from PIL import Image
    from scipy.interpolate import CloughTocher2DInterpolator, LinearNDInterpolator
    Image.MAX_IMAGE_PIXELS = None
    model = panam.load()
    body, quads = panam.placed(model)[0]['body'], model['body_quads']
    c = body[quads]
    x, y, z = np.moveaxis(c, 2, 0)
    mine = (model['body_material'] == model['body_materials'].tolist().index('BODY---torso')) & (y.max(1) < -110) & (np.abs(x).max(1) < 95) & (z.min(1) > 850) & (z.max(1) < 1190)
    ids, first = np.unique(quads[mine], return_index=True)
    uv, spots = model['body_uv'][model['body_maps'][mine].ravel()[first]], body[ids][:, [0, 2]]
    grid = np.stack(np.meshgrid(np.arange(-80, 80.1, 0.5), np.arange(870, 1160.1, 0.5), indexing='ij'), 2)
    front = CloughTocher2DInterpolator(spots, body[ids][:, 1])(grid)
    front = np.where(np.isnan(front), np.nanmean(front), front)
    image = np.asarray(Image.open(panam.FILES / 'textures' / 'MichelleTorsoFit_NM_1002.png').convert('RGB')).astype(np.float32)[..., :2] / 127.5 - 1
    u = np.nan_to_num(LinearNDInterpolator(spots, uv)(grid)) % 1
    at = [(1 - u[..., 1]) * (len(image) - 1), u[..., 0] * (len(image) - 1)]
    slope = [ndi.map_coordinates(ndi.gaussian_filter(image[..., k], 1.5), at, order=1) for k in (0, 1)]
    # The texture stores slopes. This finds the heights that have them.
    a, b = (s.mean() - s for s in slope)
    a, b = (np.block([[v, q * v[:, ::-1]], [p * v[::-1], p * q * v[::-1, ::-1]]]) for v, p, q in ((a, -1, 1), (b, 1, -1)))
    fx, fz = np.meshgrid(*(np.fft.fftfreq(n, 0.5) * 2 * np.pi for n in a.shape), indexing='ij')
    size = fx ** 2 + fz ** 2
    size[0, 0] = 1
    fine = np.real(np.fft.ifft2(-1j * (fx * np.fft.fft2(a) + fz * np.fft.fft2(b)) / size))[:front.shape[0], :front.shape[1]]
    high = fine - front
    return ndi.gaussian_filter(front, 2), ndi.gaussian_filter(high, 2) - ndi.gaussian_filter(high, 36)


def on_belly(points):
    at = [(points[:, 0] + 80) * 2, (points[:, 2] - 870) * 2]
    return [ndi.map_coordinates(v, at, order=1, mode='nearest') for v in belly()]
