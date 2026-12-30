"""Puts the man's lower spine, pelvis and thigh bones into him. Bones do not bend, so each is only turned, moved and evenly sized.

The two hip bones and the sacrum move as one piece, which keeps their joints closed. The thigh bones hang from their sockets.
Everything soft then settles between these bones and the skin: see `Warp` in fit.py."""
from functools import lru_cache

import numpy as np

from bones import between, cloud, together, under, use
from human import joint, our_joints, person

RING = ('left hip bone', 'right hip bone', 'sacrum', 'coccyx')
LUMBAR = ('first', 'second', 'third', 'fourth', 'fifth')
# How deep the bones lie under the skin at least, in mm. The crest of the hip and the outside of the thigh come closest to it.
COVER = 9.0


@lru_cache
def files():
    from bones import files as all_files
    return {n: f for n, f in all_files().items() if n in RING or n.endswith(' femur') or 'lumbar vertebra' in n}


def thin(name, count=1500):
    points = cloud(name)
    return points[::max(1, len(points) // count)]


def ring(v, middle):
    """One turn about the axis through both hips, one size and one move. He is the same on both sides, so nothing moves sideways."""
    c, s = np.cos(v[0]), np.sin(v[0])
    change = v[1] * np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
    return change, middle + [0, v[2], v[3]] - change @ middle


@lru_cache
def moves():
    """The change of every bone here."""
    from scipy.optimize import least_squares

    from place import warp
    skin, body, ours = warp('skin'), person('male', True), our_joints()
    points = np.concatenate([thin(n) for n in RING if n in files()])
    middle, goal = points.mean(0) * [0, 1, 1], skin(points)
    hips = np.array([ours[f'upperleg01.{s} head'] for s in 'LR'])
    sockets = np.array([joint(body, f'upperleg01.{s} head') for s in 'LR'])

    def miss(v):
        move = ring(v, middle)
        now = use(move, points)
        deep = np.maximum(0, COVER - under(now)[0])
        return np.concatenate([(now - goal).ravel() / np.sqrt(len(now)), 6 * deep / np.sqrt(len(now)) * 5, 0.5 * (use(move, hips) - sockets)[:, 1:].ravel()])
    pelvis = ring(least_squares(miss, [0, 1, *(goal.mean(0) - points.mean(0))[1:]], x_scale=[0.02, 0.02, 1, 1], diff_step=1e-3).x, middle)
    size = np.cbrt(np.linalg.det(pelvis[0]))
    out = {n: pelvis for n in RING if n in files()}
    for side, word in (('L', 'left'), ('R', 'right')):
        hip, knee = ours[f'upperleg01.{side} head'], ours[f'lowerleg01.{side} head']
        out[f'{word} femur'] = between(hip, knee, use(pelvis, hip[None])[0], skin(knee[None])[0], size)
    # The spine passes from the pelvis, just under the last vertebra, into the change of the trunk above.
    for n in files():
        if 'lumbar vertebra' in n:
            level = next(i for i, word in enumerate(LUMBAR) if word in n) + (0.5 if 'disk' in n else 0)
            share = np.clip((level + 1) / 6, 0, 1)
            share = share * share * (3 - 2 * share)
            points = thin(n)
            out[n] = together(points, share * use(pelvis, points) + (1 - share) * skin(points))[2]
    return out


@lru_cache
def held():
    """Points all over these bones, before and after, for the change of everything soft around them."""
    before = [thin(n, 20000) for n in moves()]
    return np.concatenate(before), np.concatenate([use(m, p) for m, p in zip(moves().values(), before)])


def place_bone(name, points):
    return use(moves()[name], points)
