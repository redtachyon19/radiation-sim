import numpy as np
from scipy import ndimage as ndi

from fit import fill
from parts import CACHE
from solids import LOW, SHAPE, solid
from tissues import ORGAN, height, layer

UPPER_ARM = ('humerus', 'biceps brachii', 'triceps brachii', 'brachialis', 'coracobrachialis', 'deltoid')


def leaks(body):
    tall = ndi.binary_closing(np.pad(body, ((0, 0), (0, 0), (8, 8)), mode='edge'), np.ones((1, 1, 15), bool))[:, :, 8:-8]
    found = np.zeros_like(body)
    middle = SHAPE[0] // 2
    for side in (slice(0, middle), slice(middle, None)):
        hollow = tall[side].sum((0, 1)) > 1.2 * body[side].sum((0, 1))
        hollow[:layer(100)] = False
        found[side] = tall[side] & hollow
    print('repaired', [round(float(height(k) + 14) / 10, 1) for k in np.flatnonzero(found.any((0, 1)))])
    return found


def outline(parts):
    body, eyes, ears = np.zeros(SHAPE, bool), np.zeros(SHAPE, bool), np.zeros(SHAPE, bool)
    for name, kind, box, mask in parts:
        if kind == 'eyes' and name == 'eyeball':
            eyes[box] |= mask
            body[box] |= mask
        elif kind == 'skin':
            (ears if name == 'ear' else body)[box] |= mask
    head = np.load(CACHE / 'head.npz')
    neck = layer(1400)
    first, mask = solid(head['solid'][head['solidFaces']])
    box = tuple(slice(a, a + n) for a, n in zip(first, mask.shape))
    new = np.zeros_like(body)
    new[box] = mask
    body[:, :, neck:] = new[:, :, neck:] | (body[:, :, neck:] & eyes[:, :, neck:])
    ears &= ~ndi.binary_opening(ndi.binary_fill_holes(body), iterations=6)
    body = fill(ndi.binary_fill_holes(body))
    body |= leaks(body)
    return body, ears


def arm_in(o, inside, reach, z, left):
    a = np.zeros_like(inside)
    marks, n = ndi.label(inside)
    for i in range(1, n + 1):
        blob = marks == i
        bones = set(np.unique(o[blob]))
        if z < 1000 and abs(left + np.nonzero(blob)[0].mean()) > 195:
            a |= blob
        elif ORGAN['arms'] in bones and not bones & {ORGAN[b] for b in ('ribs', 'spine', 'pelvis', 'femurs')}:
            a |= blob
    if 700 < z < 1335 and not a.any():
        limb = reach == 1
        if limb.any():
            index = ndi.distance_transform_edt(reach == 0, return_distances=False, return_indices=True)
            cut = inside & (reach[index[0], index[1]] == 1)
            a |= ndi.binary_opening(cut, iterations=2)
    return a


def whole_arms(arm, body):
    arm[:, :, 1:-1] |= arm[:, :, :-2] & arm[:, :, 2:] & body[:, :, 1:-1]
    for k in range(layer(700), layer(1380)):
        marks, n = ndi.label(body[:, :, k] & ~arm[:, :, k])
        sizes = np.bincount(marks.ravel())
        sizes[0] = 0
        for i in np.flatnonzero((sizes > 0) & (sizes < 0.2 * sizes.max())):
            blob = marks == i
            if abs(LOW[0] + np.nonzero(blob)[0].mean()) > 100:
                arm[:, :, k] |= blob
    return arm
