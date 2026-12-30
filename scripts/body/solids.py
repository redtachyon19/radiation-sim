import pickle
import os
import sys
from multiprocessing import get_context

# Apple's math library locks up in divided work when it uses several threads.
os.environ.setdefault('VECLIB_MAXIMUM_THREADS', '1')

import numba as nb
import numpy as np

from parts import CACHE, SEX, load_parts, triangles

Pool = get_context('fork').Pool
LOW = np.array([-340.0, -274.0, -18.0])
STEP = np.array([1.0, 1.0, 2.0])
SHAPE = (680, 328, 880)
if SEX == 'male':
    # Room in front of him for a long resting shape.
    LOW, SHAPE = LOW - [0, 130, 0], (680, 458, 880)


@nb.njit(cache=True)
def crossings(corners, low, step, shape):
    flips = np.zeros(shape, np.bool_)
    for t in range(len(corners)):
        a, b, c = corners[t, 0], corners[t, 1], corners[t, 2]
        ax, az = (a[0] - low[0]) / step[0] - 0.49987, (a[2] - low[2]) / step[2] - 0.49979
        bx, bz = (b[0] - low[0]) / step[0] - 0.49987, (b[2] - low[2]) / step[2] - 0.49979
        cx, cz = (c[0] - low[0]) / step[0] - 0.49987, (c[2] - low[2]) / step[2] - 0.49979
        area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az)
        if area == 0:
            continue
        for i in range(max(0, int(np.ceil(min(ax, bx, cx)))), min(shape[0] - 1, int(np.floor(max(ax, bx, cx)))) + 1):
            for k in range(max(0, int(np.ceil(min(az, bz, cz)))), min(shape[2] - 1, int(np.floor(max(az, bz, cz)))) + 1):
                u = ((i - ax) * (cz - az) - (cx - ax) * (k - az)) / area
                v = ((bx - ax) * (k - az) - (i - ax) * (bz - az)) / area
                if u < 0 or v < 0 or u + v >= 1:
                    continue
                y = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1])
                j = max(0, int(np.ceil((y - low[1]) / step[1] - 0.5)))
                if j < shape[1]:
                    flips[i, j, k] ^= True
    return flips


def solid(corners):
    points = corners.reshape(-1, 3)
    first = np.maximum(0, np.floor((points.min(0) - LOW) / STEP).astype(int) - 1)
    last = np.minimum(SHAPE, np.ceil((points.max(0) - LOW) / STEP).astype(int) + 2)
    flips = crossings(corners.astype(np.float64), LOW + first * STEP, STEP, tuple(int(n) for n in last - first))
    return tuple(int(n) for n in first), np.logical_xor.accumulate(flips, 1)


def convert(part):
    file, name, kind = part
    first, mask = solid(triangles(file, True))
    return file.stem, name, kind, first, mask.shape, np.packbits(mask)


if __name__ == '__main__':
    if SEX == 'female':
        import organs
        import place
        place.warp()
        place.depth()
        place.depth(False)
        organs.prepare()
    else:
        import jason
        import place
        place.warp()
        place.depth(False)
        jason.privates()
        for region in ('trunk', 'L', 'R'):
            place.warp(region)
        place.frame()
        place.depth(False, True)
    wanted = [p for p in load_parts() if p[2] not in ('hair', 'omit')]
    if '--extra' in sys.argv:
        # Only the parts from extra.py are new.
        solids = [p for p in pickle.load(open(CACHE / 'solids.pkl', 'rb')) if not p[0].startswith('extra')]
    else:
        with Pool(5) as pool:
            solids = pool.map(convert, [p for p in wanted if not str(p[0]).startswith('extra')], chunksize=8)
        pickle.dump(solids, open(CACHE / 'solids.pkl', 'wb'))
        if SEX == 'female':
            # These find their way between everything else, so they come last.
            import extra
            extra.build()
            wanted = load_parts()
    with Pool(5) as pool:
        solids += pool.map(convert, [p for p in wanted if str(p[0]).startswith('extra')], chunksize=8)
    pickle.dump(solids, open(CACHE / 'solids.pkl', 'wb'))
    volume = {}
    for _, _, kind, _, shape, bits in solids:
        volume[kind] = volume.get(kind, 0) + int(np.unpackbits(bits).sum()) * 2e-3
    print({k: round(v, 1) for k, v in volume.items()})
