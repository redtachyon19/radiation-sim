"""Moves the inside of the man's penis with the seven bones of its shaft, just as `resting.rest` moves the skin.

So the erectile tissue, the glans and the urethra fit any resting shape that hangs down, without a new build of the body."""
from functools import lru_cache

import numpy as np
from scipy.spatial import cKDTree

import resting
from resting import CM, ROOT

WIDE = 27.5  # how far to the side of the bones the inside reaches, in mm of the model
FADE = (-122.0, -72.0)  # depth in the model between which the root stops following the bones and stays with the pelvis


@lru_cache
def model():
    data = dict(np.load(ROOT / '.cache/Jason/jason.npz'))
    points, line, share = data['body_points'].astype(float), resting.straight(data), resting.shares(data)
    return points, line, share, resting.around(line, points, share)


@lru_cache
def inside():
    """Places inside the straight shaft, and how much each follows every bone. The skin around the same depth tells that."""
    points, line, share, _ = model()
    depth = np.arange(line[-1, 1] - 6, line[0, 1] + 70, 3.0)
    near = np.hypot(points[:, 0], points[:, 2] - line[1, 2]) < 32
    held = near & (share.sum(1) > 0.5)
    table = np.array([share[held][np.argsort(np.abs(points[held, 1] - y))[:24]].mean(0) for y in depth])
    table /= table.sum(1, keepdims=True)
    t = np.clip((FADE[1] - depth) / (FADE[1] - FADE[0]), 0, 1)
    table *= (t * t * (3 - 2 * t))[:, None]
    side = np.arange(-WIDE, WIDE + 1, 5.5)
    x, up = (v.ravel() for v in np.meshgrid(side, side))
    round_ = np.hypot(x, up) < WIDE + 1
    x, up = x[round_], up[round_]
    middle = np.interp(depth, line[::-1, 1], line[::-1, 2])
    seeds = np.stack([np.tile(x, len(depth)), np.repeat(depth, len(x)), np.repeat(middle, len(x)) + np.tile(up, len(depth))], 1)
    return seeds, np.repeat(table, len(x), 0)


def shaped(s):
    """Where those places are in this shape, in mm of the model. The foreskin slides over them, so it does not count. Without a shape the shaft is straight, as the model has it."""
    if s is None:
        return inside()[0]
    _, line, _, girth = model()
    seeds, share = inside()
    still = np.zeros((len(resting.STAGES), len(seeds), 3)), np.zeros((len(resting.STAGES), len(seeds), 7))
    return resting.rest(seeds, line, share, girth, [np.zeros_like(seeds)] * len(resting.FORESKIN), still, s)[0]


def rises(s):
        return False


def follow(points, before, after):
    """Moves points, in mm of the model, from one shape to another."""
    old, new = shaped(before), shaped(after)
    far, near = cKDTree(old).query(points, k=24)
    weight = 1 / (far + 1.5) ** 2
    weight /= weight.sum(1, keepdims=True)
    # The nearest places tell how this spot is turned and stretched.
    a, b = (np.einsum('ij,ijk->ik', weight, v[near]) for v in (old, new))
    from_, to = old[near] - a[:, None], (new - old)[near] - (b - a)[:, None]
    square = np.einsum('ij,ijk,ijl->ikl', weight, from_, from_) + 0.5 * np.eye(3)
    turn = np.linalg.solve(square, np.einsum('ij,ijk,ijl->ikl', weight, from_, to))
    move = b - a + np.einsum('ik,ikl->il', points - a, turn)
    return points + move * np.clip((24 - far[:, :1]) / 14, 0, 1)


def in_app(points, before, after, shift):
    """The same for points of the app, in cm. `shift` is where the model's zero lies there."""
    return follow((points - shift) / CM, before, after) * CM + shift


def in_source(points, before, after, first):
    """The same for points of the source, in mm. `first` is where the first bone lies there."""
    size, start = 1656 / 1864.743, model()[1][0]
    return first + (follow(start + (points - first) / size, before, after) - start) * size


def seated(points, skin, least=0.8):
    """Eases points inward that would be less than `least` mm under this skin, given as triangles. Both are in mm of the model."""
    import solids
    from scipy import ndimage as ndi
    low = np.floor(points.min(0)) - 14
    shape = tuple((np.ceil(points.max(0)) + 14 - low).astype(int))
    kept = solids.LOW, solids.STEP, solids.SHAPE
    try:
        solids.LOW, solids.STEP, solids.SHAPE = low, np.ones(3), shape
        # The skin is counted from the front, so all that lies in front of the points has to stay.
        first, mask = solids.solid(skin[((skin.max(1) > low) | [False, True, False]).all(1) & (skin.min(1) < low + shape).all(1)])
    finally:
        solids.LOW, solids.STEP, solids.SHAPE = kept
    body = np.zeros(shape, bool)
    a, b = np.maximum(first, 0), np.minimum(np.array(first) + mask.shape, shape)
    body[tuple(map(slice, a, b))] = mask[tuple(map(slice, a - first, b - first))]
    # Where the shaft presses into the scrotum, their skins cross, and what lies in both would count as outside.
    body = ndi.binary_fill_holes(body)
    field = ndi.gaussian_filter(ndi.distance_transform_edt(body) - ndi.distance_transform_edt(~body), 0.6)
    slope, least = np.gradient(field), least / 10 / CM
    for _ in range(8):
        at = (points - low - 0.5).T
        lack = np.maximum(0, least - ndi.map_coordinates(field, at, order=1, mode='nearest'))
        inward = np.stack([ndi.map_coordinates(g, at, order=1, mode='nearest') for g in slope], 1)
        points = points + 0.8 * lack[:, None] * inward / np.maximum(0.3, np.linalg.norm(inward, axis=1))[:, None]
    return points
