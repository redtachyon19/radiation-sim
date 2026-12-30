"""Gives her the pelvis of a woman. The source has a man's: narrow, with a tight arch at the front. A real woman's pelvis from HuBMAP is laid
over it, and every point of his hip bones, sacrum and tailbone moves onto it. What lies around the bones moves along, so muscles stay attached."""
from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

from parts import CACHE

SAVED = CACHE / 'basin.npz'
BONES = ('left hip bone', 'right hip bone', 'sacrum')
MIDDLE = -9.0  # where the middle of the HuBMAP body lies
STEP = 0.8
# How the bones go into her: the middle of the left socket there and here, the size of each axis, and the forward tilt. They keep her hips and
# spine about where they were, and leave at least 5 mm between the bone and her skin. She is slim, so they are small for her height.
SOCKET, SEAT = np.array([103.0, 59.7, 17.1]), np.array([81.0, -120.5, 844.0])
SIZE, TILT = np.array([0.79, 0.79, 0.87]), np.radians(12.5)
GAP = 2.5  # half the width of the joint at the front
# How far from the bones the space around them still moves along, in mm.
NEAR, FAR = 25.0, 110.0


def shell(corners, soft=1.0, gap=0):
    """The outer surface of several closed pieces taken together, as evenly spread points with the way each one faces.

    With a gap the pieces may be open skins: openings up to twice as wide are closed and the inside is filled."""
    from skimage.measure import marching_cubes

    from solids import crossings
    low = np.floor(corners.reshape(-1, 3).min(0)) - 7 - gap
    shape = tuple(int(n) for n in np.ceil((corners.reshape(-1, 3).max(0) + 7 + gap - low) / STEP))
    whole = np.zeros(shape, bool)
    for piece in [] if gap else pieces(corners):
        whole |= np.logical_xor.accumulate(crossings(piece.astype(np.float64), low, np.full(3, STEP), shape), 1)
    if gap:
        u, v = (g.ravel() for g in np.meshgrid(np.linspace(0, 1, 9), np.linspace(0, 1, 9)))
        u, v = u[u + v <= 1], v[u + v <= 1]
        for a, b in zip(u, v):
            i = np.floor(((1 - a - b) * corners[:, 0] + a * corners[:, 1] + b * corners[:, 2] - low) / STEP).astype(int)
            whole[tuple(i.T)] = True
    # The hip bones are hollow shells there, so any space that cannot be reached from outside is bone too.
    grown = ndi.binary_fill_holes(ndi.distance_transform_edt(~whole) <= (gap or 2.5))
    whole = whole | (ndi.distance_transform_edt(grown) > (gap or 2.5))
    away = np.clip(ndi.distance_transform_edt(whole) - ndi.distance_transform_edt(~whole), -6, 6)
    points, faces, _, _ = marching_cubes(ndi.gaussian_filter(away.astype(np.float32), soft), 0.0)
    points = low + (points + 0.5) * STEP
    return points, facing(points, faces), faces


def pieces(corners):
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    from parts import weld
    points, faces = weld(corners)
    edges = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]]])
    label = connected_components(coo_matrix((np.ones(len(edges)), edges.T), shape=(len(points),) * 2))[1][faces[:, 0]]
    return [points[faces[label == k]] for k in np.unique(label)]


def facing(points, faces):
    a, b, c = (points[faces[:, k]] for k in range(3))
    n = np.cross(b - a, c - a)
    out = np.stack([np.bincount(faces.ravel(), np.repeat(n[:, k], 3), len(points)) for k in range(3)], 1)
    return out / np.maximum(1e-9, np.linalg.norm(out, axis=1))[:, None]


def home(points):
    """Where a point of the HuBMAP body goes, so that her organs keep their places in the pelvis they came with."""
    c, k = np.cos(TILT), np.sin(TILT)
    x, y, z = ((points - [MIDDLE, 0, 0] - SOCKET * [0, 1, 1]) * SIZE).T
    return np.stack([x, c * y - k * z + SEAT[1], k * y + c * z + SEAT[2]], 1)


@lru_cache
def hers():
    """The woman's bones in place: points, the way each faces, and triangles. The left hip bone serves for both sides, so that she is even."""
    from female import scene
    from place import tuck
    out = {}
    for name, pattern in (('left hip bone', r'(ilium|ischium|pubis)_compact_bone_L'), ('sacrum', r'sacrum|coccyx')):
        points, _, faces = shell(scene('VH_F_Pelvis', pattern))
        points = home(points) + ([GAP, 0, 0] if name != 'sacrum' else 0)
        points = tuck(points, 5.0, 10.0)
        out[name] = points, facing(points, faces), faces
    flip = np.array([-1.0, 1, 1])
    points, normals, faces = out['left hip bone']
    out['right hip bone'] = points * flip, normals * flip, faces[:, ::-1]
    return out


def bone(name):
    points, _, faces = hers()[name]
    return points[faces]


def his(name):
    """The man's bone, placed in her by the general change of proportions only."""
    import bones
    return shell(bones.plain_trunk(bones.cloud(name)).reshape(-1, 3, 3))[:2]


def thin(points, normals, n, seed=0):
    keep = np.random.default_rng(seed).permutation(len(points))[:n]
    return points[keep], normals[keep]


def onto(points, normals, goal, goal_normals):
    """Moves one surface onto another. It starts as a broad change of shape and gets finer, so that every ridge finds its own partner."""
    now = points.copy()
    tree = cKDTree(np.concatenate([goal, 14 * goal_normals], 1))
    for wide in (60, 45, 34, 26, 20, 15, 11, 8, 6, 5, 4, 4, 3):
        for _ in range(4):
            n = turned(points, normals, now)
            at = tree.query(np.concatenate([now, 14 * n], 1))[1]
            forth = goal[at] - now
            back = cKDTree(np.concatenate([now, 14 * n], 1)).query(np.concatenate([goal, 14 * goal_normals], 1))[1]
            where = np.concatenate([now, now[back]])
            step = np.concatenate([forth, goal - now[back]])
            weight = 1 / (1 + (np.linalg.norm(step, axis=1) / max(6, wide / 2)) ** 2)
            now = now + smoothed(where, step, weight, now, wide)
    return now


def turned(points, normals, now):
    """Which way the surface faces after the change so far."""
    near = cKDTree(points).query(points, k=13)[1]
    x, y = points[near] - points[near].mean(1, keepdims=True), now[near] - now[near].mean(1, keepdims=True)
    u, _, v = np.linalg.svd(np.einsum('nki,nkj->nij', y, x) + 1e-6 * np.eye(3))
    u[:, :, 2] *= np.sign(np.linalg.det(u @ v))[:, None]
    return np.einsum('nij,nj->ni', u @ v, normals)


def smoothed(where, step, weight, at, wide):
    """The average step around each point."""
    cell = wide / 2.5
    low = where.min(0) - 4 * wide
    shape = tuple(np.ceil((where.max(0) + 4 * wide - low) / cell).astype(int))
    grid = (where - low) / cell - 0.5
    spread = lambda v: ndi.gaussian_filter(deposit(grid, v, shape), wide / cell / 2)
    total = spread(weight)
    look = lambda v: ndi.map_coordinates(v, ((at - low) / cell - 0.5).T, order=1)
    base = np.maximum(1e-9, look(total))
    return np.stack([look(spread(weight * step[:, k])) / base for k in range(3)], 1)


def deposit(grid, values, shape):
    first = np.floor(grid).astype(int)
    part = grid - first
    out = np.zeros(int(np.prod(shape)))
    for corner in np.ndindex(2, 2, 2):
        share = np.prod(np.where(corner, part, 1 - part), axis=1)
        out += np.bincount(np.ravel_multi_index((first + corner).T, shape), share * values, len(out))
    return out.reshape(shape)


def build():
    start, end, which = [], [], []
    for i, name in enumerate(BONES):
        p, n = thin(*his(name), 14000)
        goal, normals = thin(*hers()[name][:2], 30000)
        now = onto(p, n, goal, normals)
        print(name, 'mm off', np.quantile(cKDTree(goal).query(now)[0], [0.5, 0.95, 1]).round(1), np.quantile(cKDTree(now).query(goal)[0], [0.5, 0.95, 1]).round(1), 'moved', np.linalg.norm(now - p, axis=1).max().round(1))
        start.append(p), end.append(now), which.append(np.full(len(p), i))
    np.savez(SAVED, start=np.concatenate(start), end=np.concatenate(end), which=np.concatenate(which))


@lru_cache
def saved():
    from pathlib import Path

    from fit import FILE
    here = Path(__file__).parent
    if not SAVED.exists() or SAVED.stat().st_mtime < max(f.stat().st_mtime for f in (FILE, CACHE / 'wrapped.npz', here / 'basin.py')):
        build()
    kept = np.load(SAVED)
    return kept['start'], kept['end'], kept['which']


@lru_cache
def trees():
    start, end, which = saved()
    return cKDTree(start), [(cKDTree(start[which == i]), (end - start)[which == i]) for i in range(len(BONES))]


def step(points, name=None):
    """How far each point moves. A point of a bone goes with that bone alone. Others go with all the bones around them, less the further off they are."""
    if name in BONES:
        tree, move = trees()[1][BONES.index(name)]
        far, at = tree.query(points, k=8)
        w = 1 / (far + 0.3) ** 2
        return (w[..., None] * move[at]).sum(1) / w.sum(1)[:, None]
    from female import smooth
    out = np.zeros_like(points)
    far, _ = trees()[0].query(points)
    ids = np.flatnonzero(far < FAR)
    if len(ids):
        tree, move = coarse()
        d, at = tree.query(points[ids], k=60)
        w = np.exp(-(d - d[:, :1]) / (4 + 0.35 * d[:, :1])) / (d + 2)
        out[ids] = (w[..., None] * move[at]).sum(1) / w.sum(1)[:, None] * smooth(FAR, NEAR, far[ids])[:, None]
    return out


@lru_cache
def coarse():
    start, end, _ = saved()
    return cKDTree(start[::6]), (end - start)[::6]


if __name__ == '__main__':
    build()
