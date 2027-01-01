import gzip
import json
import os

os.environ.setdefault('VECLIB_MAXIMUM_THREADS', '1')

from multiprocessing import get_context

import numpy as np
from scipy import ndimage as ndi

from cells import unpack
from parts import SEX
from export import CENTER, OUT, SIZE, contour, outward, save_layer, simplify

Pool = get_context('fork').Pool
DEEP = ('muscle', 'skull', 'spine', 'ribs', 'pelvis', 'femurs', 'legs', 'arms', 'cartilage', 'brain', 'csf', 'cord', 'airway', 'lungs', 'heart', 'liver', 'bowel', 'stomach', 'spleen', 'kidneys', 'bladder', 'rectum')
OPEN = {('eyes',): 4, ('reproductive', 'testes'): 14, ('pouch',): 2}
SKIN = 2.0
THIN = 2.4
COUNT = 90_000


def grid():
    blob = gzip.decompress((OUT / 'tissues.bin').read_bytes())
    n = int.from_bytes(blob[:4], 'little')
    meta = json.loads(blob[4:4 + n])
    labels = unpack(blob[4 + n:], meta)
    names = np.array(['pouch' if (name, made) == ('skin', 'soft') else name or '' for name, made, _ in meta['labels']])
    step = np.array(meta['step']) * 10 / SIZE
    low = np.array(meta['origin']) * 10 / SIZE + CENTER
    return labels.transpose(2, 1, 0), names, step, low


def shown(labels, step, low):
    if SEX == 'male':
        return labels > 0
    import solids
    import truth
    first = np.round((low - solids.LOW) / solids.STEP).astype(int)
    real = np.zeros(labels.shape, bool)
    a, b = np.maximum(first, 0), np.minimum(first + labels.shape, solids.SHAPE)
    real[tuple(slice(i, j) for i, j in zip(a - first, b - first))] = truth.body()[tuple(slice(i, j) for i, j in zip(a, b))]
    return real


def half(job):
    side, labels, real, names, step, low = job
    middle = int(round(-low[0] / step[0]))
    labels = labels[middle - 14:] if side > 0 else labels[:middle + 14]
    first = low + [(middle - 14) * step[0] if side > 0 else 0, 0, 0]
    pick = lambda which: np.isin(names, which)[labels]
    far = lambda mask: ndi.distance_transform_edt(mask, sampling=step).astype(np.float32)
    real = (real[middle - 14:] if side > 0 else real[:middle + 14]) & (labels > 0)
    under = far(np.pad(real, ((0, 0), (0, 0), (1, 1))))[:, :, 1:-1] - far(~real) - SKIN
    near = far(far(~pick(DEEP)) < 7) > 7
    edge = near[0 if side > 0 else -1]
    edge |= np.logical_or.accumulate(edge, 0) & np.logical_or.accumulate(edge[::-1], 0)[::-1]
    for _ in range(2):
        for k in range(near.shape[2]):
            near[:, :, k] = ndi.binary_fill_holes(near[:, :, k])
        for i in range(near.shape[0]):
            near[i] = ndi.binary_fill_holes(near[i])
    outside = far(~near) - far(near)
    field = np.minimum(under, np.maximum(ndi.gaussian_filter(outside, (1.6, 1.6, 0.8)), THIN - under))
    for organs, room in OPEN.items():
        found = pick(organs)
        if found.any():
            field = np.minimum(field, far(~found) - room)
    field = ndi.gaussian_filter(field, (0.8, 0.8, 0.4))
    x = first[0] + (np.arange(field.shape[0]) + 0.5) * step[0]
    field = np.minimum(field, (side * x)[:, None, None])
    loose, count = ndi.label(field > 0)
    sizes = np.bincount(loose.ravel())
    field[(loose > 0) & (sizes < 2000)[loose]] = -0.5
    points, faces = contour(np.pad(field, 1, constant_values=-1), 0.0, step, first - step)
    points, faces = simplify(points, outward_all(points, faces), COUNT)
    flat = (np.abs(points[faces][:, :, 0]) < 0.6).all(1)
    slope = [np.gradient(under, step[k], axis=k) for k in range(3)]
    for _ in range(8):
        at = ((points - first) / step - 0.5).T
        inward = np.stack([ndi.map_coordinates(g, at, order=1, mode='nearest') for g in slope], 1)
        inward /= np.maximum(0.3, np.linalg.norm(inward, axis=1))[:, None]
        points = points + np.clip(-0.4 - ndi.map_coordinates(under, at, order=1, mode='nearest'), 0, 4)[:, None] * inward
    points[np.unique(faces[flat]), 0] = 0
    corners, own = np.unique(faces[flat], return_inverse=True)
    faces = np.concatenate([faces[~flat], len(points) + own.reshape(-1, 3)])
    points = np.concatenate([points, points[corners]])
    volume = float((field > 0).sum() * step.prod() / 1000 * (SIZE ** 3))
    return points, faces, volume


def outward_all(points, faces):
    a, b, c = (points[faces[:, i]] for i in range(3))
    return faces if np.einsum('ij,ij->i', a - points.mean(0), np.cross(b - a, c - a)).sum() > 0 else faces[:, ::-1]


if __name__ == '__main__':
    labels, names, step, low = grid()
    real = shown(labels, step, low)
    with Pool(2) as pool:
        sides = pool.map(half, [(side, labels, real, names, step, low) for side in (1, -1)])
    print('liters', [round(v / 1000, 2) for *_, v in sides])
    save_layer('fat', [('fat', 'Fat', points, faces, None) for points, faces, _ in sides])
