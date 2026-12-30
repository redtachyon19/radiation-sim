"""Hangs the man's testes in the scrotum of his model.

The source's testes are 7 ml each, which is small for an adult, and the model's joint for them is near the neck of the scrotum."""
from functools import lru_cache

import numpy as np

# The middle of each testis, and half its width, depth and length, in mm. That makes 17 ml each. The left one hangs a little lower, as in most men.
PLACE = {'left': (14.5, -193.0, 783.5), 'right': (-15.0, -193.0, 786.5)}
HALF = np.array([12.3, 15.3, 21.5])
TURN, THIN = 28, 0.6  # degrees that the epididymis goes further back, and how much of its thickness is kept


@lru_cache
def ball(side):
    """The middle and half size of the source's testis."""
    from parts import named, raw
    points = np.concatenate([raw(f).reshape(-1, 3) for f in named(f'{side} testis')]).astype(float)
    return (points.min(0) + points.max(0)) / 2, np.ptp(points, 0) / 2


def hung(side, points):
    """Moves and sizes points of the source as this testis."""
    middle, half = ball(side)
    return PLACE[side] + (points - middle) / half * HALF


def place(name, points):
    side = name.split()[0]
    out = hung(side, points)
    if 'epididymis' in name:
        # It lies on the surface of the testis, not in it, from the upper end down along the back.
        off = (out - PLACE[side]) / HALF
        turn, y, z = np.radians(TURN), off[:, 1].copy(), off[:, 2].copy()
        off[:, 1], off[:, 2] = y * np.cos(turn) + z * np.sin(turn), z * np.cos(turn) - y * np.sin(turn)
        far = np.maximum(np.linalg.norm(off, axis=1), 1e-6)[:, None]
        out = PLACE[side] + off / far * (1.07 + THIN * np.maximum(far - 1, 0)) * HALF
    return out


def inside(points, reach=30.0):
    """Whether each point is in the scrotum or the penis: the skin nearest to it is theirs. Neither has fat under its skin."""
    from scipy.spatial import cKDTree
    from jason import is_, load, placed
    from mesh import finer
    model = load()
    skin, quads, _, kind = finer(model, placed()[0]['body'], 'body', is_(model, 'Torso', 'Legs', 'Jason'), 1)
    own = np.zeros(len(skin), bool)
    own[np.unique(quads[kind == model['body_materials'].tolist().index('Jason Penis')])] = True
    own[np.unique(quads[kind != model['body_materials'].tolist().index('Jason Penis')])] = False
    used = np.unique(quads)
    far, near = cKDTree(skin[used]).query(points, distance_upper_bound=reach)
    good = np.isfinite(far)
    out = np.zeros(len(points), bool)
    out[good] = own[used][near[good]]
    # The same skin goes on over the pubic bone and behind the scrotum, where there is fat.
    y, z = points[:, 1], points[:, 2]
    return out & ((y < -166) & (z < 818) | (y < -210) & (z < 842))
