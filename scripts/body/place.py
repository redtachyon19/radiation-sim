from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi

from fit import Warp, fill
from human import base, person, smooth_mesh, split
from parts import SEX

FREE = ('testes', 'reproductive', 'urethra', 'skin', 'hair', 'omit')
SLIM = {'male': 0.0, 'female': 2.0}
ROOM = {'male': 0.0, 'female': 5.0}
INNER = ('ribs', 'cartilage', 'lungs', 'trachea', 'bronchi', 'heart', 'liver', 'gallbladder', 'stomach', 'spleen', 'pancreas', 'kidneys', 'ureters',
         'glands', 'bowel', 'esophagus', 'arteries', 'veins')
CELL = 3.0
CORNER = np.array([-345.0, -279, -24])
SIZE = (230, 113, 592)


@lru_cache
def warp():
    return Warp(SEX)


@lru_cache
def skin(flat=False):
    points, faces, uv = smooth_mesh(person(SEX, flat), 'body', 1)
    return points, split(faces), uv


@lru_cache
def depth():
    import solids
    points, faces, _ = skin(True)
    keep = (solids.LOW, solids.STEP, solids.SHAPE)
    solids.LOW, solids.STEP, solids.SHAPE = CORNER, np.full(3, CELL), SIZE
    try:
        first, mask = solids.solid(points[faces])
    finally:
        solids.LOW, solids.STEP, solids.SHAPE = keep
    body = np.zeros(SIZE, bool)
    body[tuple(slice(a, a + n) for a, n in zip(first, mask.shape))] = mask
    body = fill(body)
    field = CELL * (ndi.distance_transform_edt(body) - ndi.distance_transform_edt(~body))
    field = ndi.gaussian_filter(field, 0.7).astype(np.float32)
    return field, np.stack(np.gradient(field, CELL))


def settle(points, slim, room):
    field, slope = depth()
    at = ((points - CORNER) / CELL - 0.5).T
    d = ndi.map_coordinates(field, at, order=1, mode='nearest')
    inward = np.stack([ndi.map_coordinates(s, at, order=1, mode='nearest') for s in slope], 1)
    inward /= np.maximum(0.3, np.linalg.norm(inward, axis=1))[:, None]
    goal = np.where(d < 5, 2.5 + (np.maximum(d, -6) + 6) * 2.5 / 11, d)
    goal = goal + slim * np.clip(1 - goal / 45, 0, 1)
    goal = goal - room * np.clip((goal - 6) / 14, 0, 1) * np.clip((95 - goal) / 40, 0, 1) * np.clip(points[:, 2] / 40 - 21, 0, 1) * np.clip(34 - points[:, 2] / 40, 0, 1)
    return points + (goal - d)[:, None] * inward


def eyeball():
    points = person(SEX)
    quads, groups = base()[2], base()[4]
    out = []
    for side in 'lr':
        mesh, faces, _ = smooth_mesh(points, f'helper-{side}-eye', 1)
        out.append(mesh[split(faces)])
    return np.concatenate(out)


def place(name, kind, corners):
    if name == 'eyeball':
        return eyeball()
    points = warp()(corners.reshape(-1, 3))
    if kind not in FREE:
        points = settle(points, SLIM[SEX] if kind in ('muscle', 'tendons') else 0, ROOM[SEX] if kind in INNER else 0)
    if SEX == 'female':
        import female
        points = female.arrange(kind, points)
    return points.reshape(corners.shape)
