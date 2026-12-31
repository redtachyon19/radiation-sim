"""The last step for the 3D view: nothing that lies under the skin may show through it.

Earlier steps fit each part under the skin, but afterward it is smoothed and made of fewer triangles, which can put a corner or the middle of a triangle outside.
This checks the finished files against the skin that the app draws, and moves what is too close. It only moves points, so it can run again at any time.

    SEX=female python3 under.py    or SEX=male"""
import gzip
import json
import os
from multiprocessing import get_context
from pathlib import Path

os.environ.setdefault('VECLIB_MAXIMUM_THREADS', '1')

import numba
import numpy as np
from scipy import ndimage as ndi

from parts import SEX

OUT = Path(__file__).resolve().parents[2] / 'src/body/data' / SEX
# How deep each kind of part lies at least, in cm. Bones and most organs keep their shape, so they are not moved. The rectum ends right at the skin.
DEEP = {'muscles': {'muscle': 0.18}, 'fat': {'fat': 0.15}, 'vessels': {'arteries': 0.12, 'veins': 0.12, 'nerves': 0.12, 'lymph': 0.12}, 'skeleton': {'ligaments': 0.15}, 'organs': {'rectum': 0.03}}
PAD = 1.2  # how far around a box the skin still counts, in cm
# Spots on a triangle that are checked, as shares of its three corners.
SPOTS = np.array([(a, b, 6 - a - b) for a in range(7) for b in range(7 - a)]) / 6


@numba.njit(cache=True)
def winding(corners, low, step, shape):
    """How many times the skin goes around each cell, counted along the second axis. Skin that overlaps itself, as in the armpits, counts twice and stays inside."""
    turns = np.zeros(shape, np.int8)
    for t in range(len(corners)):
        a, b, c = corners[t, 0], corners[t, 1], corners[t, 2]
        ax, az = (a[0] - low[0]) / step - 0.49987, (a[2] - low[2]) / step - 0.49979
        bx, bz = (b[0] - low[0]) / step - 0.49987, (b[2] - low[2]) / step - 0.49979
        cx, cz = (c[0] - low[0]) / step - 0.49987, (c[2] - low[2]) / step - 0.49979
        area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az)
        if area == 0:
            continue
        for i in range(max(0, int(np.ceil(min(ax, bx, cx)))), min(shape[0] - 1, int(np.floor(max(ax, bx, cx)))) + 1):
            for k in range(max(0, int(np.ceil(min(az, bz, cz)))), min(shape[2] - 1, int(np.floor(max(az, bz, cz)))) + 1):
                u = ((i - ax) * (cz - az) - (cx - ax) * (k - az)) / area
                v = ((bx - ax) * (k - az) - (i - ax) * (bz - az)) / area
                if u < 0 or v < 0 or u + v >= 1:
                    continue
                j = max(0, int(np.ceil((a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]) - low[1]) / step - 0.5)))
                if j < shape[1]:
                    turns[i, j, k] += 1 if area > 0 else -1
    for i in range(shape[0]):
        for k in range(shape[2]):
            for j in range(1, shape[1]):
                turns[i, j, k] += turns[i, j - 1, k]
    return turns


def inside(skin, low, high, step):
    """Which cells of a box a surface goes around. The surface can have holes, such as the skin at the eyes and the mouth, so it is asked along all three axes, and two of them decide."""
    shape = np.ceil((high - low) / step).astype(int)
    votes = np.zeros(shape, np.int8)
    for axis in range(3):
        order = [(axis + 2) % 3, axis, (axis + 1) % 3]
        near = np.ones(len(skin), bool)
        for k in (order[0], order[2]):
            near &= (skin[:, :, k].max(1) > low[k]) & (skin[:, :, k].min(1) < high[k])
        votes += np.transpose(winding(skin[near][:, :, order], low[order], step, tuple(int(n) for n in shape[order])) != 0, np.argsort(order))
    return votes >= 2


def depth(skin, low, high, step):
    """How deep each cell of a box lies under the skin."""
    under = inside(skin, low, high, step)
    away = ndi.distance_transform_edt(under, sampling=step) - ndi.distance_transform_edt(~under, sampling=step)
    return ndi.gaussian_filter(away.astype(np.float32), 0.6)


def read(name):
    blob = gzip.decompress((OUT / f'{name}.bin').read_bytes())
    size = int.from_bytes(blob[:4], 'little')
    head = json.loads(blob[4:4 + size])
    start, n = 4 + size, head['vertices']
    points = np.frombuffer(blob, '<u2', n * 3, start).reshape(-1, 3) * head['scale'] + head['origin']
    return blob, head, start, points, np.frombuffer(blob, '<u2', head['indices'], start + n * 6)


def skin():
    _, head, _, points, indices = read('skin')
    corners = [points[v:v + n][indices[i:i + m].reshape(-1, 3).astype(int)] for organ, title, v, n, i, m, *_ in head['parts'] if title in ('Skin', 'Cut face')]
    return np.concatenate(corners).astype(np.float64)


def settle(job):
    """The new places of the parts' points in one box."""
    low, high, step, parts = job
    field = depth(SURFACE, low - PAD, high + PAD, step)
    slope = np.gradient(field, step)
    look = lambda f, p: ndi.map_coordinates(f, ((p - low + PAD) / step - 0.5).T, order=1, mode='nearest')
    out = []
    for points, faces, least in parts:
        # Points in the same place stay together.
        places, index = np.unique(np.round(points, 4), axis=0, return_inverse=True)
        index = index.ravel()
        faces = index[faces]
        mine = ((places >= low) & (places < high)).all(1)
        # Triangles with a corner in this box. Their other corners may lie outside, where the next box moves them.
        faces = faces[mine[faces].any(1) & ((places[faces] > low - PAD + 2 * step) & (places[faces] < high + PAD - 2 * step)).all((1, 2))]
        middle = np.abs(places[:, 0]) < 0.004
        now = places.copy()
        used = np.zeros(len(places), bool)
        used[faces.ravel()] = True
        used |= mine
        at = np.flatnonzero(used & ((places > low - PAD) & (places < high + PAD)).all(1))
        first = look(field, places[at])
        # Those that lay furthest out stay closest to the skin, so layers keep their order.
        goal = np.where(first < least, least * (0.6 + 0.4 * np.exp(np.minimum(0, first - least) / least)), -9)

        # Where the skin has thin folds there may be no room at all, so no point goes much farther than it lay outside.
        most = np.full(len(places), 0.2)
        most[at] += 1.4 * np.maximum(0, goal - first)

        def held(p):
            way = p - places
            way *= np.minimum(1, most / np.maximum(1e-9, np.linalg.norm(way, axis=1)))[:, None]
            way[middle, 0] = 0
            return places + way

        def inward(p):
            way = np.stack([look(s, p) for s in slope], 1)
            return way / np.maximum(0.3, np.linalg.norm(way, axis=1))[:, None]
        for _ in range(12):
            short = np.clip(goal - look(field, now[at]), 0, 0.15)
            now[at] += short[:, None] * inward(now[at])
            now = held(now)
        for _ in range(30):
            spots = np.einsum('sk,fkd->fsd', SPOTS, now[faces])
            short = 0.45 * least - look(field, spots.reshape(-1, 3)).reshape(spots.shape[:2])
            bad = short.max(1) > 0
            if not bad.any():
                break
            worst = short[bad].argmax(1)
            row = np.arange(bad.sum())
            push = inward(spots[bad][row, worst]) * np.minimum(short[bad][row, worst], 0.1)[:, None]
            share = SPOTS[worst]
            share = share / (share ** 2).sum(1)[:, None]
            total, count = np.zeros_like(now), np.zeros(len(now))
            for k in range(3):
                np.add.at(total, faces[bad][:, k], push * share[:, k:k + 1])
                np.add.at(count, faces[bad][:, k], share[:, k] > 0)
            now = held(now + total / np.maximum(1, count)[:, None])
        out.append((mine[index], now[index]))
    return out


def boxes(low, high):
    """The groin has thin folds, so it gets small cells. The rest is cut into slabs."""
    groin = np.array([-10, -8, 84.0]), np.array([10, 11, 99.0])
    edges = np.linspace(low[2] - 0.5, high[2] + 0.5, max(3, int((high[2] - low[2]) / 16) + 1))
    return [(np.array([low[0] - 0.5, low[1] - 0.5, a]), np.array([high[0] + 0.5, high[1] + 0.5, b]), 0.1) for a, b in zip(edges[:-1], edges[1:])], (*groin, 0.05)


def main():
    global SURFACE
    SURFACE = skin()
    files = {name: read(name) for name in DEEP}
    parts = []
    for name, (_, head, _, points, indices) in files.items():
        for organ, title, v, n, i, m, *_ in head['parts']:
            if organ in DEEP[name]:
                parts.append((name, title, v, points[v:v + n], indices[i:i + m].reshape(-1, 3).astype(int), DEEP[name][organ]))
    slabs, groin = boxes(SURFACE.min((0, 1)), SURFACE.max((0, 1)))
    given = [p[3].copy() for p in parts]
    places = [p[3].copy() for p in parts]
    # The groin comes last, so that its fine cells have the final say. In its folds a second round takes what the first one leaves.
    for stage in (slabs, [groin], [groin]):
        jobs, owners = [], []
        for low, high, step in stage:
            near = [k for k, p in enumerate(places) if ((p >= low) & (p < high)).all(1).any()]
            jobs.append((low, high, step, [(places[k], parts[k][4], parts[k][5]) for k in near]))
            owners.append(near)
        with get_context('fork').Pool(4) as pool:
            for near, found in zip(owners, pool.map(settle, jobs, chunksize=1)):
                for k, (mine, now) in zip(near, found):
                    places[k][mine] = now[mine]
    far = sorted(((np.linalg.norm(a - b, axis=1).max() * 10, parts[k][1]) for k, (a, b) in enumerate(zip(given, places))), reverse=True)
    print(sum(d > 0.05 for d, _ in far), 'parts moved. The most, in mm:', [(round(float(d), 1), t) for d, t in far[:12]])
    for name, (blob, head, start, points, _) in files.items():
        points = points.copy()
        for k, (owner, _, v, own, *_) in enumerate(parts):
            if owner == name:
                points[v:v + len(own)] = places[k]
        packed = np.clip(np.round((points - head['origin']) / head['scale']), 0, 65535).astype('<u2').tobytes()
        whole = blob[:start] + packed + blob[start + len(packed):]
        (OUT / f'{name}.bin').write_bytes(gzip.compress(whole, 9, mtime=0))


if __name__ == '__main__':
    main()
