"""Builds the glans and the erectile tissue as smooth solids that fill the skin of the model.

The source's glans is a thin shell of few triangles, so stretching it leaves gaps and corners. Here the skin itself, with the shaft straight, gives the shape:
all that lies far enough under it is tissue, and one curved border divides the glans from the shaft behind it. Only the roots keep the shape of the source."""
from functools import lru_cache

import fast_simplification
import numpy as np
from scipy import ndimage as ndi

from brawn import smooth

CELL = 0.5  # mm of the model
NOSE = 13.0  # how far the shaft's tissue ends behind the tip of the glans
COUNT = {'corpus ca': 16000, 'corpus sp': 7000, 'glans pen': 7000}  # triangles
SEAM = 0.15  # half the gap between two kinds of tissue


def filled(corners, low, shape):
    """How far each cell lies inside a closed surface. Outside it is negative."""
    from solids import crossings
    mask = np.logical_xor.accumulate(crossings(corners.astype(np.float64), low, np.ones(3) * CELL, shape), 1)
    return (ndi.distance_transform_edt(mask) - ndi.distance_transform_edt(~mask)).astype(np.float32) * CELL


@lru_cache
def rested():
    """The skin in the shape that the body is built with, as triangles in mm of the model."""
    import resting
    from follow import model
    from human import split
    from jason import is_
    data = dict(np.load(resting.ROOT / '.cache/Jason/jason.npz'))
    points, line, share, girth = model()
    shapes = [data[f'foreskin_{n}'] for n in resting.FORESKIN]
    hooded = resting.hood(points, resting.own_quads(data), share, shapes[-1])
    return resting.rest(points, line, share, girth, shapes, hooded, resting.chosen())[0][split(data['body_quads'][is_(data, 'Torso', 'Legs', 'Jason')])]


@lru_cache
def solids():
    """The triangles of each part, with the shaft straight, in mm of the model."""
    import resting
    import shaft
    from follow import model
    from human import split
    from jason import SKIN, is_
    from mesh import finer
    from parts import named, raw
    from skimage import measure
    source = {n: np.concatenate([raw(f).reshape(-1, 3) for f in named(n)]).astype(float) for n in shaft.PARTS[:2]}
    old = {n: shaft.finished(n, shaft.straight(shaft.drawn(n, p)), np.ones(len(p))) for n, p in source.items()}
    data = dict(np.load(resting.ROOT / '.cache/Jason/jason.npz'))
    points, quads, _, _ = finer(data, model()[0], 'body', is_(data, *SKIN), 1)
    every = np.concatenate(list(old.values()))
    low = np.floor(every.min(0)) - 6
    low[:2] = min(low[0], -40), points[:, 1].min() - 4
    shape = tuple(int(n) for n in np.ceil((np.maximum(every.max(0) + 6, [40, -1e9, model()[1][-1, 2] + 42]) - low) / CELL))
    x, y, z = (low[k] + (np.arange(shape[k]) + 0.5) * CELL for k in range(3))
    y, center = y[None, :, None], model()[1][-1, 2] + 2.1
    # The rows of cells are counted from the front, where nothing lies in front of the glans.
    deep = ndi.gaussian_filter(filled(points[split(quads)], low, shape), 0.8)

    # The border: a dome whose edge is the rim of the glans.
    tip, back, depth, reach, *_ = shaft.caps()
    angle = np.arctan2(z[None] - center, x[:, None])
    far = np.hypot(z[None] - center, x[:, None])
    rim = shaft.at(back, angle.ravel()).reshape(angle.shape)
    wide = shaft.at(reach, angle.ravel(), ((np.minimum(rim, depth[-1]) - depth[0]) / 2).ravel()).reshape(angle.shape)
    border = (tip + NOSE + (rim - tip - NOSE) * np.minimum(far / (wide - 3.5), 1) ** 2)[:, None, :]
    glans = np.minimum(deep - shaft.WALL, border - SEAM - y)

    # In front the skin gives the shape, and at the root the source.
    front, root = 30 * smooth(-150, -178, y), 0.22 * np.maximum(y + 156, 0)
    # Two shapes run into each other without an edge.
    joined = lambda a, b: (a + b + np.sqrt((a - b) ** 2 + 16)) / 2 - 0.4
    body, tube = (filled(old[n].reshape(-1, 3, 3), low, shape) for n in shaft.PARTS[:2])
    marks, skin, _, middle = shaft.room()
    column = np.broadcast_to((y - marks[0]) / 4, (1, len(y.ravel()), 1)).ravel()
    ring = np.stack([shaft.at(skin, angle.ravel(), np.full(angle.size, c)).reshape(angle.shape) for c in column], 1)
    # Near the root the space under the skin goes on into the belly, so there the width of the shaft limits it as well.
    room = np.minimum(np.minimum(deep, ring - far[:, None, :]) - shaft.COVER, -102 - y)
    height = np.interp(y, marks, middle[:, 1])
    # Below the urethra, the tissue around it goes on to the skin.
    half = 8.5
    below = half - np.hypot(x[:, None, None], np.maximum(z[None, None] - height, 0))
    tube = np.minimum(joined(tube, np.minimum(below, room) - root), room + 12 * smooth(-190, -150, y) + 300 * smooth(-150, -115, y))
    body = np.minimum(np.minimum(joined(body - front, room - root), np.where(y < -125, room, 30)), 30 * (y > -165) - below - 2 * SEAM)
    out = {}
    fields = {shaft.PARTS[0]: np.minimum(np.minimum(body, -tube - 2 * SEAM), y - border - SEAM), shaft.PARTS[1]: np.minimum(tube, y - border - SEAM), shaft.PARTS[2]: glans}
    for name, field in fields.items():
        field = ndi.gaussian_filter(np.clip(field, -4, 4), 1.2)
        # Crumbs are left out.
        lumps, _ = ndi.label(field > 0)
        size = np.bincount(lumps.ravel())
        size[0] = 0
        field = np.where((lumps > 0) & (size[lumps] < 0.02 * size.max()), -0.5, field)
        if name == shaft.PARTS[2]:
            # The slit of the model goes in last, since the smoothing above would close it.
            way = [np.interp(y, shaft.MEATUS[:, 1], shaft.MEATUS[:, k]) for k in (0, 2)]
            slit = np.minimum(shaft.SLIT[0] - np.abs(x[:, None, None] - way[0]), shaft.SLIT[1] - np.abs(z[None, None] - way[1]))
            field = np.minimum(field, -np.minimum(slit, -271.5 - y))
        spots, faces, _, _ = measure.marching_cubes(np.pad(field, 1, constant_values=-4), 0)
        spots, faces = fast_simplification.simplify(spots.astype(np.float32), faces[:, ::-1].astype(np.int32), 1 - COUNT[name[:9]] / len(faces), agg=7)
        out[name] = (low + (spots.astype(float) - 0.5) * CELL)[faces]
    return out
