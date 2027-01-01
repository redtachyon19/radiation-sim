import os
import pickle
import re
from functools import lru_cache
from pathlib import Path

os.environ.setdefault('SEX', 'female')

import numpy as np
from scipy import ndimage as ndi

from parts import CACHE

SAVED = CACHE / 'apart.pkl'
KIDNEY = '^{0} (kidney|renal pyramids|renal pelvis)'
COLON = '^(colon|appendix|.* taenia)$'
RENAL_NEIGHBORS = '^(jejunum|colon|appendix|.* taenia|pancreas|pancreatic duct)$'
YIELDS = [
    (KIDNEY.format('right'), '^right (eleventh|twelfth) rib$', 1),
    (KIDNEY.format('left'), '^left (eleventh|twelfth) rib$', 1),
    ('^right adrenal', KIDNEY.format('right'), 1),
    ('^left adrenal', KIDNEY.format('left'), 1),
    ('^right adrenal', '^(eleventh|twelfth) thoracic vertebra$', 1),
    ('^duodenum$', '^pancreas$', 1),
    ('^gallbladder$', '^duodenum$', 0.5),
    ('^duodenum$', '^gallbladder$', 1),
    ('^duodenum$', KIDNEY.format('right'), 1),
    ('^jejunum$', '^pancreas$', 1),
    ('^stomach$', '^pancreas$', 1),
    (COLON, '^gallbladder$', 1),
    (COLON, '^pancreas$', 1),
    (COLON, KIDNEY.format('right'), 1),
    (COLON, KIDNEY.format('left'), 1),
    ('^liver$', KIDNEY.format('right'), 1),
    ('^liver$', '^right adrenal', 1),
    ('^liver$', '^gallbladder$', 1),
    ('^spleen$', KIDNEY.format('left'), 1),
    ('^spleen$', '^left adrenal', 1),
    ('^spleen$', '^stomach$', 1),
    ('^spleen$', '^colon$', 1),
    ('lobe of thymus$', '^wall of heart$', 1),
    ('lobe of thymus$', '^(manubrium|body of sternum)$', 1),
    (RENAL_NEIGHBORS, '^left kidney$', 1),
    (RENAL_NEIGHBORS, '^right kidney$', 1),
    ('^(duodenum|jejunum)$', '^(pancreas|left kidney|right kidney)$', 1),
]
GROWS, MORE, ROOM = '^pancreas$', 5.0, '^(duodenum|jejunum|stomach|spleen|gallbladder|liver|colon)$|^(left|right) kidney$|lumbar vertebra$'
GAP = 0.8
REACH = 12.0
TRY = os.environ.get('APART_MASKS')
CELL = np.array([1.0, 1.0, 2.0])


def push(mine, other, low, share):
    away = ndi.distance_transform_edt(~other, sampling=CELL) - ndi.distance_transform_edt(other, sampling=CELL)
    deep = np.where(mine & (away < GAP), GAP - away, 0)
    if deep.max() == 0:
        return None
    deep = ndi.gaussian_filter(ndi.maximum_filter(deep, (13, 13, 7)), 3 / CELL)
    much = share * deep * np.clip((REACH - away) / (REACH + deep), 0, 1)
    way = np.stack(np.gradient(ndi.gaussian_filter(away, 2 / CELL), *CELL))
    way /= np.maximum(np.linalg.norm(way, axis=0), 0.3)
    return low, np.stack([ndi.gaussian_filter(much * w, 1 / CELL) for w in way]).astype(np.float32)


def grow(mine, other, low):
    edt = lambda m: ndi.distance_transform_edt(m, sampling=CELL)
    own = edt(~mine) - edt(mine)
    much = np.maximum(edt(~other) - GAP, 0) * 0.8
    way = np.stack(np.gradient(ndi.gaussian_filter(own, 1 / CELL), *CELL))
    way /= np.maximum(np.linalg.norm(way, axis=0), 0.3)
    return low, np.stack([ndi.gaussian_filter(np.minimum(much, MORE) * w, 0.7 / CELL) for w in way]).astype(np.float32)


def moved(points, step):
    low, change = step
    at = ((points - low) / CELL - 0.5).T
    return points + np.stack([ndi.map_coordinates(c, at, order=1, cval=0.0) for c in change], 1)


def fresh():
    here = Path(__file__).parent
    sources = [here / n for n in ('apart.py', 'female.py', 'organs.py', 'basin.py', 'bones.py', 'flesh.py')] + [CACHE / 'flesh.npz']
    return SAVED.exists() and SAVED.stat().st_mtime > max(f.stat().st_mtime for f in sources)


def prepare():
    if fresh():
        return
    from parts import load_parts, triangles
    from solids import LOW, solid
    wanted = '|'.join(f'(?:{p})' for row in YIELDS for p in row[:2]) + f'|{GROWS}|{ROOM}'
    corners = {n: triangles(f, True, False).astype(float) for f, n, _ in load_parts() if not str(f).startswith('extra') and re.search(wanted, n)}
    masks = {n: solid(c) for n, c in corners.items()}
    start, wall = masks['wall of heart']
    shut = ndi.binary_closing(np.pad(wall, 12), iterations=10)[12:-12, 12:-12, 12:-12] | wall
    masks['wall of heart'] = start, ndi.binary_fill_holes(shut)
    steps = []

    def cells(names, first, last):
        out = np.zeros(last - first, bool)
        for n in names:
            start, mask = masks[n]
            p = np.argwhere(mask) + start - first
            out[tuple(p[((p >= 0) & (p < out.shape)).all(1)].T)] = True
        return out

    def take(pattern, step):
        for n in corners:
            if re.search(pattern, n):
                corners[n] = moved(corners[n].reshape(-1, 3), step).reshape(-1, 3, 3)
                masks[n] = solid(corners[n])
        steps.append((pattern, *step))

    [pancreas] = [n for n in corners if re.search(GROWS, n)]
    first = np.array(masks[pancreas][0]) - [12, 12, 6]
    last = first + masks[pancreas][1].shape + [24, 24, 12]
    size = masks[pancreas][1].sum()
    take(GROWS, grow(cells([pancreas], first, last), cells([n for n in corners if re.search(ROOM, n)], first, last), LOW + first * CELL))
    print(f'the pancreas grows from {size * 2e-3:.0f} to {masks[pancreas][1].sum() * 2e-3:.0f} cm3')
    for pattern, against, share in YIELDS:
        mine, other = ([n for n in corners if re.search(p, n)] for p in (pattern, against))
        assert mine and other, (pattern, against)
        for turn in range(6 if share == 1 else 1):
            box = lambda names: (np.min([masks[n][0] for n in names], 0), np.max([np.add(masks[n][0], masks[n][1].shape) for n in names], 0))
            (a, b), (c, d) = box(mine), box(other)
            pad = np.array([26, 26, 13])
            first, last = np.maximum(a, c) - pad, np.minimum(b, d) + pad
            if (last - first <= 2 * pad).any():
                break
            m, o = cells(mine, first, last), cells(other, first, last)
            before = (m & o).sum() * CELL.prod() / 1000
            step = push(m, o, LOW + first * CELL, share)
            if step is None or (turn and before < 0.02 and pattern not in (RENAL_NEIGHBORS, '^(duodenum|jejunum)$')):
                break
            take(pattern, step)
            print(f'{pattern} / {against}: {before:.2f} to {(cells(mine, first, last) & o).sum() * CELL.prod() / 1000:.2f} cm3, moved up to {np.linalg.norm(step[1], axis=0).max():.1f} mm')
    if TRY:
        pickle.dump({n: (m[0], m[1]) for n, m in masks.items()}, open(TRY, 'wb'))
    part = SAVED.with_suffix('.part')
    part.write_bytes(pickle.dumps(steps))
    part.replace(SAVED)
    saved.cache_clear()


@lru_cache
def saved():
    return pickle.loads(SAVED.read_bytes())


def fit(name, corners):
    for pattern, *step in saved() if re.search(GROWS, name) or any(re.search(row[0], name) for row in YIELDS) else ():
        if re.search(pattern, name):
            corners = moved(corners.reshape(-1, 3), step).reshape(-1, 3, 3)
    return corners


if __name__ == '__main__':
    import organs
    import place
    place.warp()
    place.depth()
    place.depth(False)
    organs.prepare()
