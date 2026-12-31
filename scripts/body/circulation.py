"""Male pelvic branches. Source coordinates in mm, distal paths in Jason's straight frame."""
from functools import lru_cache
from pathlib import Path
import numpy as np
from scipy.interpolate import PchipInterpolator

SIDES = {'left': 1, 'right': -1}
BRANCHES = {f'extra_pelvic_{word}_{key}': (word, key) for word in SIDES
            for key in ('artery', 'vein', 'deep', 'dorsal')}
BRANCHES['extra_pelvic_return'] = ('', 'return')
LABELS = {'artery': 'internal pudendal artery', 'vein': 'internal pudendal vein',
          'deep': 'deep artery of penis', 'dorsal': 'dorsal artery of penis',
          'return': 'deep dorsal vein of penis'}


def parts():
    return [(Path(key), (word + ' ' + LABELS[k]).strip(), 'veins' if k in ('vein', 'return') else 'arteries')
            for key, (word, k) in BRANCHES.items()]


def tube(path, radius):
    path = np.asarray(path)
    lengths = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    t = np.linspace(0, lengths[-1], int(lengths[-1] / 2) + 2)
    spline = PchipInterpolator(lengths, path)
    centers = spline(t)
    tangent = np.gradient(centers, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    axis = np.empty_like(tangent)
    last = np.array([1., 0., 0.])
    for i, direction in enumerate(tangent):
        last = last - direction * (direction @ last)
        axis[i] = last = last / np.linalg.norm(last)
    angle = np.arange(10)[:, None] * np.pi / 5
    radial = axis[:, None] * np.cos(angle) + np.cross(tangent, axis)[:, None] * np.sin(angle)
    rings = centers[:, None] + radial * np.linspace(*radius, len(t))[:, None, None]
    nxt = np.roll(rings, -1, axis=1)
    a, b, c, d = rings[:-1], nxt[:-1], nxt[1:], rings[1:]
    sides = np.stack([a,b,c,a,c,d], axis=2).reshape(-1,3,3)
    caps = [np.stack([np.tile(centers[i], (10,1)), u[i], v[i]], axis=1)
            for i,u,v in [(0,nxt,rings),(-1,rings,nxt)]]
    return np.concatenate([sides, *caps])


@lru_cache
def branch(key):
    import follow, jason, resting
    word, kind = BRANCHES[key]
    side = SIDES.get(word, 0)
    if kind in ('artery', 'vein'):
        vein = kind == 'vein'
        # End rings of the fitted internal iliacs. Pass medial to the ischium
        # then under the pubic arch, keeping the paired vessels separate.
        start = {('left','artery'):[25,-59,897], ('right','artery'):[-22,-69,899],
                 ('left','vein'):[21,-74,901], ('right','vein'):[-26,-73,901]}[word,kind]
        route = [[34,-69,875],[38,-82,851],[30,-102,833],[16,-119,816],[9,-144,810],[9,-169,816]]
        path = [start] + [[side*(x-4*vein),y-4*vein,z] for x,y,z in route]
        if vein:
            path.append([0,-181,825])
        return tube(path, (1.65,1.25) if vein else (1.35,1.0))
    deep = kind == 'deep'
    # Bilateral intracavernosal paths and a dorsal bundle above the urethra.
    y = np.array([-96,-115,-140,-170,-200,-230,-250,-263])
    x = np.array([7,9,11,13,13,12,10,8]) if deep else np.full(len(y), 4.)
    z = np.array([944,946,948,949,949,949,948,947]) if deep else np.array([951,957,963,967,967,964,962,957])
    straight = np.column_stack([side*x, y, z])
    first = jason.placed()[1]['shaft1']
    start = follow.model()[1][0]
    fitted = first + (follow.follow(straight, None, resting.chosen()) - start) * (1656 / 1864.743)
    root = [9*side,-169,816] if side else [0,-181,825]
    return tube([root, *fitted], (0.95,0.58) if side else (1.35,0.85))
