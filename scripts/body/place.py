from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi

from fit import Warp, fill
from human import base, person, smooth_mesh, split
from parts import SEX

FREE = ('testes', 'reproductive', 'urethra', 'skin', 'hair', 'omit')
ROOM = 9.0
INNER = ('lungs', 'trachea', 'bronchi', 'heart', 'liver', 'gallbladder', 'stomach', 'spleen', 'pancreas', 'kidneys', 'ureters',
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
def depth(flat=True):
    import solids
    points, faces, _ = skin(flat)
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


def settle(points, room):
    field, slope = depth()
    at = ((points - CORNER) / CELL - 0.5).T
    d = ndi.map_coordinates(field, at, order=1, mode='nearest')
    inward = np.stack([ndi.map_coordinates(s, at, order=1, mode='nearest') for s in slope], 1)
    inward /= np.maximum(0.3, np.linalg.norm(inward, axis=1))[:, None]
    goal = np.where(d < 5, 2.5 + (np.maximum(d, -6) + 6) * 2.5 / 11, d)
    goal = goal - room * np.clip((goal - 6) / 14, 0, 1) * np.clip((95 - goal) / 40, 0, 1) * np.clip(points[:, 2] / 40 - 21, 0, 1) * np.clip(34 - points[:, 2] / 40, 0, 1)
    return points + (goal - d)[:, None] * inward


def tuck(points, margin=3.0, soft=14.0):
    """Eases anything close to the visible skin inward, so that it ends up at least the margin below it. Deeper parts stay where they are."""
    field, slope = depth(False)
    goal = None
    for _ in range(6):
        at = ((points - CORNER) / CELL - 0.5).T
        d = ndi.map_coordinates(field, at, order=1, mode='nearest')
        inward = np.stack([ndi.map_coordinates(s, at, order=1, mode='nearest') for s in slope], 1)
        inward /= np.maximum(0.3, np.linalg.norm(inward, axis=1))[:, None]
        if goal is None:
            goal = np.where(d < soft, margin + (soft - margin) * np.exp((np.minimum(d, soft) - soft) / (soft - margin)), d)
        points = points + np.maximum(0, goal - d)[:, None] * inward * 0.7
    return points


def eyeball():
    points = person(SEX)
    quads, groups = base()[2], base()[4]
    out = []
    for side in 'lr':
        mesh, faces, _ = smooth_mesh(points, f'helper-{side}-eye', 1)
        out.append(mesh[split(faces)])
    return np.concatenate(out)


def place(name, kind, corners):
    if SEX == 'male':
        return corners
    if name == 'eyeball':
        return eyeball()
    import bones
    if kind in bones.KINDS:
        points = bones.place_bone(name, corners.reshape(-1, 3))
        return (tuck(points, 1.5, 6.0) if kind == 'nose' or name.endswith('nasal bone') else points).reshape(corners.shape)
    # The diaphragm lies between the lungs and the liver, so it has to move just as they do.
    if kind in ('muscle', 'tendons') and name != 'diaphragm':
        import flesh
        return flesh.fit(corners.reshape(-1, 3), name).reshape(corners.shape)
    import female
    import organs
    points = organs.fit(name, kind, corners.reshape(-1, 3)) if kind not in FREE else warp()(corners.reshape(-1, 3))
    return female.arrange(kind, points).reshape(corners.shape)
