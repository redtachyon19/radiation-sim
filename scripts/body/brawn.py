"""Fills the man out with muscle. The muscles come from a slimmer man, so after the fit a thick layer of fat would be left over them.

The bones and organs stay where they are, and the outside of all muscles together moves out until only a lean layer is left under the skin.
What lies between spreads evenly, the way heat does, so the muscles get thicker but keep their order and stay on their bones.

    python3 brawn.py    works out the change and saves it. This comes after jason.py wrap and before solids.py"""
import os
import re
from functools import lru_cache
from multiprocessing import get_context

os.environ.setdefault('VECLIB_MAXIMUM_THREADS', '1')

import numpy as np
from scipy import ndimage as ndi

from parts import CACHE

FILE = CACHE / 'brawn.npz'
CELL = 4.0
LOW, SHAPE = np.array([-216.0, -276, 540]), (108, 84, 150)
# It fades out above and below what the app shows of him, which is between 657 and 1031 here.
FADE = (570, 640, 1045, 1115)
MOVES = ('muscle', 'tendons', 'arteries', 'veins')
STAYS = ('pelvis', 'femurs', 'spine', 'discs', 'ribs', 'cartilage', 'bowel', 'bladder', 'rectum', 'prostate', 'kidneys', 'liver', 'stomach', 'spleen', 'pancreas')
# How much stiffer everything else is than the muscles, and how much of the hollows between them should go away.
STIFF, SHRINK = 25.0, 0.8
# From the outside of the skin to the muscle, in mm: on the thigh, over the buttocks, and around the waist.
THIGH, SEAT, WAIST = 6.5, 10.0, 7.0
# These move already as part of the arms, or are too deep to be the outside of anything.
ARMS = r'finger|thumb|hand|wrist|forearm|carpi|digitorum (superficialis|profundus)|digiti|pollicis|indicis|brachi|pronator|supinator|palmar'


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def look(field, points):
    return ndi.map_coordinates(field, ((points - LOW) / CELL - 0.5).T, order=1, mode='nearest')


def under(points):
    """How deep points lie under the skin, and which way is outward. The arms do not count."""
    from place import CELL as cell, CORNER, depth
    field, slope = depth(False, True)
    at = ((points - CORNER) / cell - 0.5).T
    out = -np.stack([ndi.map_coordinates(s, at, order=1, mode='nearest') for s in slope], 1)
    return ndi.map_coordinates(field, at, order=1, mode='nearest'), out / np.maximum(0.3, np.linalg.norm(out, axis=1))[:, None]


def cells_of(part):
    """The cells that one part fills."""
    import solids
    from parts import raw
    from place import place
    file, name, kind = part
    none, corners = (kind, np.zeros((0, 3), int)), raw(file).astype(float)
    # Heights hardly change, so what lies far above or below can be left out right away.
    if corners[..., 2].max() < LOW[2] - 60 or corners[..., 2].min() > LOW[2] + SHAPE[2] * CELL + 60:
        return none
    corners = place(name, kind, corners)
    if (corners.max((0, 1)) < LOW + CELL).any() or (corners.min((0, 1)) > LOW + (np.array(SHAPE) - 1) * CELL).any():
        return none
    # Cells of half the size, so that thin sheets are not lost.
    solids.LOW, solids.STEP, solids.SHAPE = LOW, np.full(3, CELL / 2), tuple(2 * n for n in SHAPE)
    first, mask = solids.solid(corners)
    points = np.floor((corners.reshape(-1, 3) - LOW) / CELL).astype(int)
    found = np.concatenate([(np.argwhere(mask) + first) // 2, points])
    return kind, np.unique(found[((found >= 0) & (found < SHAPE)).all(1)], axis=0)


def goal(points):
    x, y, z = np.abs(points[:, 0]), points[:, 1], points[:, 2]
    behind = smooth(-90, -50, y)
    low = THIGH + (SEAT - THIGH) * behind * smooth(770, 810, z)
    return low + (WAIST - low) * smooth(920, 980, z)


def share(points):
    """How much of the way the muscles go. The middle of the groin and the cleft behind it are filled with fat in everyone."""
    x, z = np.abs(points[:, 0]), points[:, 2]
    middle = smooth(52, 28, x) * smooth(765, 800, z) * smooth(885, 855, z)
    return smooth(*FADE[:2], z) * smooth(*FADE[:1:-1], z) * (1 - middle)


def filled():
    """The cells of the muscles, of what else moves with them, and of everything that stays."""
    import place
    from parts import load_parts
    place.BRAWN = False
    place.depth(False), place.depth(False, True), place.frame()
    for region in ('trunk', 'L', 'R'):
        place.warp(region)
    # Generated vessels are already in fitted coordinates and have no raw mesh.
    parts = [p for p in load_parts() if not p[0].name.startswith('extra_pelvic_') and p[2] in MOVES + STAYS and not re.search(ARMS, p[1])]
    soft, along, firm = (np.zeros(SHAPE, bool) for _ in range(3))
    with get_context('fork').Pool(5) as pool:
        for kind, at in pool.imap_unordered(cells_of, parts, chunksize=4):
            (firm if kind in STAYS else soft if kind == 'muscle' else along)[tuple(at.T)] = True
    return soft, along & ~soft, firm


def hollows(empty):
    """How much each empty cell should shrink. The belly has its own fat and room for the bowel, so it is left alone."""
    x, y, z = np.moveaxis(LOW + (np.moveaxis(np.indices(SHAPE), 0, -1) + 0.5) * CELL, -1, 0)
    belly = smooth(835, 855, z) * smooth(95, 75, np.abs(x)) * smooth(-55, -75, y)
    middle = smooth(45, 30, np.abs(x)) * smooth(770, 800, z)
    return SHRINK * ndi.gaussian_filter(empty * (1 - belly) * (1 - middle) * smooth(950, 920, z) * smooth(FADE[0], FADE[1], z), 0.5) * empty


def settled(guess, inside, stiff, shrink):
    """Finds the change between places where it is known. Where it is stiff, it keeps to what it should do: shrink, or stay the same size. What is soft has to stretch instead."""
    from scipy import sparse
    from scipy.sparse.linalg import cg
    ids = np.full(inside.shape, -1)
    ids[inside] = np.arange(inside.sum())
    at = np.argwhere(inside)
    n, own = len(at), stiff[inside]
    total, right, rows, columns, values = np.zeros(n), np.zeros((n, 3)), [], [], []
    for axis in range(3):
        for step in (-1, 1):
            other = at.copy()
            other[:, axis] += step
            other = tuple(other.T)
            hold = 2 * own * stiff[other] / (own + stiff[other])
            total += hold
            # A cell that shrinks draws its neighbors closer.
            right[:, axis] += hold * step * CELL * (shrink[inside] + shrink[other]) / 2
            j = ids[other]
            free = j >= 0
            rows.append(np.flatnonzero(free)), columns.append(j[free]), values.append(-hold[free])
            right[~free] += hold[~free, None] * guess[other][~free]
    matrix = (sparse.diags(total) + sparse.coo_matrix((np.concatenate(values), (np.concatenate(rows), np.concatenate(columns))), (n, n))).tocsr()
    out = guess.copy()
    for k in range(3):
        out[inside, k] = cg(matrix, right[:, k], x0=guess[inside][:, k], rtol=1e-4, maxiter=1500, M=sparse.diags(1 / total))[0]
    return out


def work_out():
    soft, along, firm = filled()
    middle = lambda ids: LOW + (ids + 0.5) * CELL
    grid = middle(np.argwhere(np.ones(SHAPE, bool)))
    deep = under(grid)[0].reshape(SHAPE)
    # Everything inside the outer face of the muscles, with the gaps between them.
    whole = (soft | along | firm) & (deep > 0)
    far = lambda mask: ndi.distance_transform_edt(np.pad(mask, 6), sampling=CELL)[6:-6, 6:-6, 6:-6]
    grown = ndi.distance_transform_edt(~np.pad(whole, 6), sampling=CELL) <= 14
    whole |= (ndi.distance_transform_edt(grown, sampling=CELL) > 14)[6:-6, 6:-6, 6:-6] & (deep > 0)
    for k in range(SHAPE[2]):
        whole[:, :, k] = ndi.binary_fill_holes(whole[:, :, k])
    face = whole & ~ndi.binary_erosion(whole, border_value=1) & ~firm
    ids = np.argwhere(face)
    start = middle(ids)
    now, want = start.copy(), goal(start)
    # The face moves out step by step, always straight toward the skin. The outside of a cell lies half a cell further out than its middle.
    for _ in range(40):
        d, out = under(now)
        now += np.clip(0.5 * (d - want - CELL / 2), -1, 2.5)[:, None] * out
    move = (now - start) * share(start)[:, None]
    # Neighbors on the face go together, so that it stays even.
    from scipy.spatial import cKDTree
    tree = cKDTree(start)
    near = tree.query(start, k=40, distance_upper_bound=16)
    weight = np.where(np.isfinite(near[0]), np.exp(-(np.minimum(near[0], 99) / 7) ** 2), 0)
    padded = np.concatenate([move, np.zeros((1, 3))])
    move = np.einsum('ij,ijk->ik', weight, padded[near[1]]) / weight.sum(1)[:, None]
    fixed = face | firm
    known = np.zeros((*SHAPE, 3))
    known[tuple(ids.T)] = move
    nearest = ndi.distance_transform_edt(~fixed, return_distances=False, return_indices=True)
    guess = known[tuple(nearest)]
    # Outside of the muscles there is only fat, and there the change of the face goes on.
    onto = ndi.distance_transform_edt(~face, return_distances=False, return_indices=True)
    guess[~whole] = known[tuple(onto)][~whole]
    inside = whole & ~fixed
    inside[[0, -1]] = inside[:, [0, -1]] = inside[:, :, [0, -1]] = False
    # The muscles grow, and not the vessels or the gaps between them.
    empty = whole & ~(soft | along | firm)
    change = settled(guess, inside, np.where(soft, 1.0, STIFF), hollows(empty))
    size = np.linalg.det(np.moveaxis(np.stack(np.gradient(change, CELL, axis=(0, 1, 2)), -1), (3, 4), (-2, -1)) + np.eye(3))
    print('size of a cell of muscle afterwards', np.percentile(size[soft & whole], [0.1, 1, 50, 99]).round(2))
    field = np.moveaxis(change, 3, 0).astype(np.float32)
    np.savez_compressed(FILE, field=field)
    print('muscles move out by', np.percentile(np.linalg.norm(move, axis=1), [50, 90, 100]).round(1), 'mm')


@lru_cache
def change():
    return np.load(FILE)['field']


def grow(points):
    """Moves points of the muscles and of the vessels between them."""
    inside = ((points > LOW) & (points < LOW + np.array(SHAPE) * CELL)).all(1)
    out = points.copy()
    out[inside] += np.stack([look(f, points[inside]) for f in change()], 1)
    return out


if __name__ == '__main__':
    work_out()
