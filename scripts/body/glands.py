from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi
from skimage import measure

from female import smooth

STEP = 0.7
LAYERS = ((10, 0.42, 0.97, 0.42, 6.6), (6, 0.30, 0.80, 0.85, 6.6))


def place(angle, out, deep):
    from organs import around, nipple, reach, spot
    angle, out, deep = np.broadcast_arrays(np.asarray(angle, float), out, deep)
    r = out * np.minimum(around(reach(), (angle + np.pi) % (2 * np.pi) - np.pi), 50)
    x, z = r * np.cos(angle), r * np.sin(angle)
    skin, wall = (v.reshape(x.shape) for v in spot(x.ravel(), z.ravel()))
    skin, wall = skin + 7 * smooth(4, 14, r), wall - 6
    return np.stack([nipple()[0] + x, skin + deep * (wall - skin), nipple()[2] + z], -1)


def path(points, count=60):
    from scipy.interpolate import PchipInterpolator
    points = np.asarray(points)
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])
    line = PchipInterpolator(along, points)(np.linspace(0, along[-1], count))
    return ndi.gaussian_filter1d(line, 2, axis=0, mode='nearest')


@lru_cache
def layout():
    import truth
    from organs import base, chest, nipple
    mask, low = truth.part([10, -270, 1090], [190, -100, 1290])
    under = truth.Field(mask, low, truth.solids.STEP)
    _, wall, corner = chest()
    wall = ndi.minimum_filter(wall, (13, 7))
    behind = lambda p: np.minimum(base(p[:, 2]) + 3, np.min([ndi.map_coordinates(wall, [s * p[:, 0] - corner[0] - 0.5, (p[:, 2] - corner[2]) / 2 - 0.5], order=1) for s in (1, -1)], 0)) - p[:, 1]
    chance = np.random.default_rng(7)
    balls, tubes = [], []
    for layer, (count, start, end, deep, thick) in enumerate(LAYERS):
        for n in range(count):
            angle = 2 * np.pi * (n + 0.5 * layer) / count + chance.uniform(-0.09, 0.09)
            last = end * chance.uniform(0.9, 1.0)
            t = np.linspace(0, 1, 50)
            middle = place(angle + 0.12 * np.sin(3 * t + n), start + (last - start) * t, deep + 0.07 * np.sin(4 * t + 2 * n))
            tries = chance.integers(0, 50, 5000)
            wide = thick * (0.5 + 0.55 * np.sin(np.pi * (0.15 + 0.7 * t[tries])))
            way = chance.normal(size=(5000, 3))
            way *= (chance.random(5000) ** (1 / 3) / np.linalg.norm(way, axis=1))[:, None]
            spots, sizes = middle[tries] + way * wide[:, None], chance.uniform(2.9, 4.1, 5000)
            good = (under(spots)[0] > sizes + 4) & (behind(spots) > sizes + 1)
            chosen = []
            for i in np.flatnonzero(good):
                if all(np.linalg.norm(spots[i] - spots[j]) > 4.9 for j in chosen):
                    chosen.append(i)
            if len(chosen) < 6:
                continue
            spots, sizes = spots[chosen], sizes[chosen]
            balls.append(np.column_stack([spots, sizes]))
            turn = np.array([np.cos(angle), 0, np.sin(angle)])
            tip = nipple() + turn * (1.0 + 1.2 * layer) + [0, 2.6, 0]
            line = path([tip, tip + turn * 0.8 + [0, 6, 0], tip + turn * (7.5 - 2.5 * layer) + [0, 13 + 4 * layer, 0], place(angle, start * 0.75, (deep + 0.3) / 2 + 0.05), middle[4], middle[22], middle[38]], 160)
            inside = (np.linalg.norm(line[:, None] - spots[None], axis=2) < sizes - 1).any(1)
            if inside.any():
                line = line[:np.flatnonzero(inside)[-1] + 1]
            s = np.linspace(0, 1, len(line))
            tubes.append(np.column_stack([line, 0.75 + 0.35 * (1 - s) + 0.7 * np.exp(-((s - 0.27) / 0.05) ** 2)]))
            for near in (12, 22, 32):
                root = line[np.linalg.norm(line - middle[near], axis=1).argmin()]
                for i in np.argsort(np.linalg.norm(spots - middle[near], axis=1))[3:9:3]:
                    tubes.append(np.column_stack([np.linspace(root, spots[i], 24), np.full(24, 0.65)]))
    return np.concatenate(balls), np.concatenate(tubes)


def surface(balls, blend):
    low = balls[:, :3].min(0) - 8
    shape = np.ceil((balls[:, :3].max(0) + 8 - low) / STEP).astype(int)
    total = np.zeros(shape, np.float32)
    for *middle, size in balls:
        reach = size + 6 * blend
        a = np.maximum(0, np.floor((middle - reach - low) / STEP).astype(int))
        b = np.minimum(shape, np.ceil((middle + reach - low) / STEP).astype(int) + 1)
        axes = [((np.arange(i, j) * STEP + o - m) ** 2).astype(np.float32) for i, j, o, m in zip(a, b, low, middle)]
        away = np.sqrt(axes[0][:, None, None] + axes[1][None, :, None] + axes[2][None, None, :]) - size
        total[tuple(slice(i, j) for i, j in zip(a, b))] += np.exp(np.minimum(-away / blend, 30))
    field = np.log(np.maximum(total, 1e-6))
    points, faces, _, _ = measure.marching_cubes(field, 0.0)
    return (low + points * STEP)[faces]


@lru_cache
def left(part):
    balls, tubes = layout()
    return surface(balls, 0.45) if part == 'lobes' else surface(tubes, 0.12)


def build(part, side):
    corners = left(part)
    return corners.copy() if side > 0 else corners[:, ::-1] * [-1, 1, 1]
