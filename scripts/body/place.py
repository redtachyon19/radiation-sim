from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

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
def warp(region=None):
    return Warp(SEX, region)


@lru_cache
def skin(flat=False):
    points, faces, uv = smooth_mesh(person(SEX, flat), 'body', 1)
    return points, split(faces), uv


@lru_cache
def depth(flat=True, armless=False):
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
    if SEX == 'male':
        # The neutral body closes the cleft between the buttocks and has no penis. Above the neck only the neutral body counts, because his mouth is open.
        import jason
        solids.LOW, solids.STEP, solids.SHAPE = CORNER, np.full(3, CELL), SIZE
        try:
            first, mask = solids.solid(jason.outer_skin())
        finally:
            solids.LOW, solids.STEP, solids.SHAPE = keep
        neck = int((1400 - CORNER[2]) / CELL)
        body[:, :, :neck] = False
        mask = mask[:, :, :neck - first[2]]
        body[tuple(slice(a, a + n) for a, n in zip(first, mask.shape))] |= mask
        if armless:
            # Below the armpits, the arms hang so close to the chest that something could settle on the wrong side of the gap.
            from fit import on_arm
            cells = np.argwhere(body)
            near = cKDTree(person(SEX)[:13380]).query(CORNER + (cells + 0.5) * CELL)[1]
            arm = (on_arm()[near] > 0.6) & (cells[:, 2] < (1330 - CORNER[2]) / CELL)
            body[tuple(cells[arm].T)] = False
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


def tuck(points, margin=3.0, soft=14.0, armless=False):
    """Eases anything close to the visible skin inward, so that it ends up at least the margin below it. Deeper parts stay where they are."""
    field, slope = depth(False, armless)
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


@lru_cache
def frame():
    """The bones of the arms and of the rest of the source body."""
    from parts import raw, source_parts
    cloud = lambda kinds: np.concatenate([raw(f).reshape(-1, 3)[::12] for f, _, k in source_parts() if k in kinds])
    return cKDTree(cloud(('arms',))), cKDTree(cloud(('ribs', 'spine', 'pelvis', 'femurs', 'legs')))


def carried(points, share):
    """Moves points of the source with the arm or with the trunk. The share of the arm is between 0 and 1."""
    out = warp('trunk')(points)
    for side, mine in (('L', points[:, 0] > 0), ('R', points[:, 0] <= 0)):
        on = mine & (share > 0)
        if on.any():
            out[on] += share[on, None] * (warp(side)(points[on]) - out[on])
    return out


def man(name, kind, points):
    if kind in ('reproductive', 'testes', 'urethra'):
        import jason
        return tuck(points + jason.privates()(points), 1.5, 5.0)
    free = np.zeros(len(points), bool)
    if kind == 'arms':
        out = carried(points, np.ones(len(points)))
    elif kind in ('muscle', 'tendons', 'arteries', 'veins'):
        arm, trunk = frame()
        a, b = arm.query(points)[0], trunk.query(points)[0]
        t = np.clip((b / np.maximum(a + b, 1e-6) - 0.35) / 0.3, 0, 1)
        out = carried(points, t * t * (3 - 2 * t))
        free = t < 0.4
    else:
        out = carried(points, np.zeros(len(points)))
        free = ~free
    if kind in ('arms', 'legs', 'femurs', 'pelvis') or name.endswith(('scapula', 'clavicle')):
        # Bones do not take on the bumps of the skin, so each is turned and sized as a whole.
        flat = np.concatenate([points, np.ones((len(points), 1))], 1)
        out = flat @ np.linalg.lstsq(flat, out, rcond=None)[0]
    if kind == 'prostate':
        # It comes out a little smaller than in most adults.
        out = out.mean(0) + 1.05 * (out - out.mean(0))
    out[free] = tuck(out[free], 1.5, 6.0, True)
    out[~free] = tuck(out[~free], 1.5, 6.0)
    return out


def place(name, kind, corners):
    if name == 'eyeball':
        return eyeball()
    if SEX == 'male':
        return man(name, kind, corners.reshape(-1, 3)).reshape(corners.shape)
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
