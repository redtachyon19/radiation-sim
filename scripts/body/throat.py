"""The soft parts of her neck and mouth that the source lacks. Each starts from a simple shape and is pressed into the room between the bones and muscles around it."""
import re

import numpy as np

from female import HUBMAP, scene
from ways import Room, ball, join, solids, sweep


def bone(name, kind):
    from ways import BONES
    return kind in BONES


def flesh(name, kind):
    return kind in ('muscle', 'tendons')


def lumps(points, size, seed):
    """An uneven surface, as glands made of small lobules have."""
    q = points / size
    turn = np.random.default_rng(seed).normal(size=(5, 3))
    turn /= np.linalg.norm(turn, axis=1)[:, None]
    return sum(np.sin(2 * np.pi * (q @ t) + i * 1.7) for i, t in enumerate(turn)) / 5


def thyroid():
    room = Room([-34, -132, 1338], [34, -76, 1398], 0.8)
    p = room.points
    x = np.abs(p[..., 0])
    q = np.stack([x, p[..., 1], p[..., 2]], -1)
    # Each lobe leans outward toward its lower end, and a bridge joins them in front of the windpipe.
    lobe = q - np.stack([13.5 - 0.12 * (q[..., 2] - 1367), -103 + 0.25 * (q[..., 2] - 1367), np.full(x.shape, 1367.0)], -1)
    shape = ball(lobe, 0, [8.0, 9.5, 21.0])
    shape = join(shape, ball(q, [0, -108.5, 1357], [16, 4.5, 6.5]), 3)
    pipe = room.away(lambda n, k: k in ('trachea', 'larynx', 'esophagus', 'spine'))
    around = room.away(lambda n, k: k in ('muscle', 'arteries', 'veins'))
    field = np.maximum(shape + 0.5 * lumps(p, 6, 1), np.maximum(1.0 - pipe, np.maximum(-0.8 - around, 3.5 - room.under())))
    return [('thyroid', 'Thyroid gland', room.mesh(field, 0.9))]


def parathyroids():
    out = []
    for side, word in ((1, 'left'), (-1, 'right')):
        for z, y, name in ((1374, -92, 'superior'), (1354, -94, 'inferior')):
            room = Room([side * 14 - 7, y - 7, z - 7], [side * 14 + 7, y + 7, z + 7], 0.5)
            out.append(('thyroid', f'{word} {name} parathyroid gland', room.mesh(ball(room.points, [side * 14, y, z], [1.8, 1.6, 3.0]), 0.3)))
    return out


def salivary():
    out = []
    for side, word in ((1, 'left'), (-1, 'right')):
        flip = lambda low, high: (np.minimum(np.array(low) * [side, 1, 1], np.array(high) * [side, 1, 1]), np.maximum(np.array(low) * [side, 1, 1], np.array(high) * [side, 1, 1]))
        # In front of the ear, over the back edge of the jaw.
        room = Room(*flip([20, -150, 1398], [66, -82, 1486]))
        q = room.points * [side, 1, 1]
        shape = join(ball(q, [49, -112, 1449], [9, 15, 22]), ball(q, [43, -102, 1428], [9, 9, 17]), 5)
        shape = join(shape, ball(q, [54, -127, 1458], [5, 13, 9]), 4)
        hard = room.away(lambda n, k: bone(n, k) or k in ('arteries', 'veins'))
        soft = room.away(flesh)
        field = np.maximum(shape + 1.1 * lumps(q, 7, 2), np.maximum(1.0 - hard, np.maximum(-0.6 - soft, 3.2 - room.under())))
        out.append(('salivary', f'{word} parotid gland', room.mesh(field)))
        # Under the back half of the jaw.
        room = Room(*flip([4, -165, 1384], [52, -104, 1434]))
        q = room.points * [side, 1, 1]
        shape = ball(q, [30, -130, 1408], [10, 15, 11])
        hard = room.away(lambda n, k: bone(n, k) or k in ('arteries', 'veins'))
        soft = room.away(flesh)
        field = np.maximum(shape + 1.0 * lumps(q, 6, 3), np.maximum(0.8 - hard, np.maximum(-1.2 - soft, 3.2 - room.under())))
        out.append(('salivary', f'{word} submandibular gland', room.mesh(field)))
        room = Room(*flip([0, -176, 1398], [30, -132, 1432]), 0.7)
        q = room.points * [side, 1, 1]
        shape = ball(q - np.stack([0.42 * (q[..., 1] + 153), 0 * q[..., 0], 0 * q[..., 0]], -1), [12, -153, 1414], [3.6, 13, 5])
        field = np.maximum(shape + 0.6 * lumps(q, 5, 4), np.maximum(0.6 - room.away(bone), -1.0 - room.away(flesh)))
        out.append(('salivary', f'{word} sublingual gland', room.mesh(field, 0.6)))
    return out


def tongue():
    room = Room([-32, -186, 1392], [32, -98, 1462], 0.8)
    p = room.points
    y, z = p[..., 1], p[..., 2]
    shape = ball(p, [0, -146, 1427], [19, 24, 12.5])
    shape = join(shape, ball(p, [0, -128, 1420], [16.5, 14, 17]), 9)
    shape = join(shape, ball(p, [0, -163, 1427], [13, 9.5, 5.5]), 7)
    # A shallow furrow runs along the middle of the top.
    shape = shape + 1.3 * np.exp(-(p[..., 0] / 1.8) ** 2) * (z > 1430)
    hard = room.away(bone)
    soft = room.away(flesh)
    top = room.away(lambda n, k: k == 'skull' and re.search('maxilla|palatine', n) is not None)
    field = np.maximum(shape, np.maximum(1.0 - hard, np.maximum(0.2 - soft, 2.5 - top)))
    return [('tongue', 'Tongue', room.mesh(field, 1.0))]


# The back wall of the throat: height, how far back it lies, its half width and how far its sides come forward.
WALL = np.array([[1381, -93, 9, 7], [1390, -97.5, 13, 10], [1402, -106, 15, 12], [1415, -110.5, 15.5, 13], [1430, -112.5, 15, 14], [1446, -112.5, 15, 16], [1460, -113, 14, 17], [1470, -115, 11, 14]])


def wall(z):
    return [np.interp(z, WALL[:, 0], WALL[:, i]) for i in (1, 2, 3)]


def pharynx():
    """A trough of muscle, open to the front, from the base of the skull down to the esophagus."""
    room = Room([-26, -140, 1376], [26, -84, 1476], 0.8)
    p = room.points
    back, wide, deep = wall(p[..., 2])
    x, y = p[..., 0], p[..., 1]
    r = np.sqrt((x / wide) ** 2 + (np.maximum(0, y - (back - deep)) / deep) ** 2)
    outer = (r - 1) * np.minimum(wide, deep)
    shell = np.maximum(outer, -(outer + 2.6))
    field = np.maximum(shell, np.maximum(back - deep * 1.35 - y, np.maximum(1378 - p[..., 2], p[..., 2] - 1471)))
    hard = room.away(lambda n, k: k in ('skull', 'spine', 'discs', 'larynx', 'teeth'))
    field = np.maximum(field, 0.5 - hard)
    return [('throat', 'Pharynx', room.mesh(field, 0.7))]


def palate():
    room = Room([-22, -146, 1424], [22, -100, 1462], 0.7)
    p = room.points
    t = np.clip((p[..., 1] + 134) / 20, 0, 1.0)
    middle = 1446 - 9 * t ** 1.6
    shape = np.maximum(np.abs(p[..., 2] - middle) - (2.6 - 0.9 * t), np.maximum(np.abs(p[..., 0]) - (15 - 4 * t), np.maximum(-136 - p[..., 1], p[..., 1] + 115.5)))
    shape = join(shape, ball(p, [0, -116.5, 1432.5], [2.6, 2.4, 6.0]), 2)
    field = np.maximum(shape, 0.4 - room.away(bone))
    out = [('throat', 'Soft palate and uvula', room.mesh(field, 0.7))]
    for side, word in ((1, 'left'), (-1, 'right')):
        room = Room([side * 13 - 9, -134, 1414], [side * 13 + 9, -110, 1444], 0.6)
        field = np.maximum(ball(room.points, [side * 12.5, -121, 1429], [3.6, 5, 9]) + 0.7 * lumps(room.points, 4, 5), 0.5 - room.away(bone))
        out.append(('throat', f'{word} palatine tonsil', room.mesh(field, 0.5)))
    return out


def larynx():
    """The cartilages of a real woman's voice box, moved so that her thyroid cartilage lies where ours does."""
    ours = next(p for p in solids() if p[1] == 'thyroid cartilage')
    from solids import LOW, STEP
    low = LOW + np.array(ours[3]) * STEP
    high = low + np.array(ours[4]) * STEP
    theirs = scene('VH_F_Lung', 'thyroid_cartilage').reshape(-1, 3)
    a, b = theirs.min(0), theirs.max(0)
    size = np.array([(high - low)[0] / (b - a)[0], (high - low)[1] / (b - a)[1], (high - low)[2] / (b - a)[2]])
    size = np.clip(size, 0.6, 0.95)
    place = lambda q: (q - (a + b) / 2) * size + (low + high) / 2
    out = []
    for pattern, title in (('cricoid_cartilage', 'Cricoid cartilage'), ('epiglotic_cartilage', 'Epiglottis'), ('arytenoid_cartilage_L|corniculate_cartilage_L', 'left arytenoid cartilage'),
                           ('arytenoid_cartilage_R|corniculate_cartilage_R', 'right arytenoid cartilage')):
        out.append(('larynx', title, place(scene('VH_F_Lung', pattern))))
    # The vocal folds run from the arytenoids forward to the inside of the thyroid cartilage.
    for side, word in ((1, 'left'), (-1, 'right')):
        back = out[2 if side == 1 else 3][2].reshape(-1, 3)
        foot = back[back[:, 2] < np.quantile(back[:, 2], 0.3)]
        foot = foot[foot[:, 1] < np.quantile(foot[:, 1], 0.2)].mean(0)
        shield = place(theirs)
        level = shield[(np.abs(shield[:, 2] - foot[2]) < 3) & (np.abs(shield[:, 0]) < 6)]
        front = np.array([side * 0.8, (level[:, 1].min() if len(level) else low[1]) + 4.5, foot[2]])
        out.append(('throat', f'{word} vocal fold', sweep(np.array([foot, (foot + front) / 2, front]), [1.4, 1.2, 0.9], [2.0, 1.8, 1.4], up=[0, 0, 1.0])))
    return out


def aortic_valve():
    """Placed at the start of her aorta. The other three valves, which both hearts have, say how it is turned."""
    from bones import together, use
    from solids import LOW, STEP
    middle = lambda n: next(LOW + (np.array(p[3]) + np.array(p[4]) / 2) * STEP for p in solids() if p[1] == n)
    names = ('tricuspid valve', 'mitral valve', 'pulmonary valve')
    theirs = [scene('VH_F_Heart', n.replace(' ', '_')).reshape(-1, 3) for n in names]
    move = together(np.array([(t.min(0) + t.max(0)) / 2 for t in theirs]), np.array([middle(n) for n in names]))
    valve = scene('VH_F_Heart', 'aortic_valve')
    placed = use(move, valve.reshape(-1, 3))
    aorta = next(p for p in solids() if p[1] == 'ascending aorta')
    from ways import unpack
    first, mask = unpack(aorta)
    low = LOW + (first + np.argwhere(mask[:, :, 2:7]) .mean(0) + [0.5, 0.5, 2.5]) * STEP
    wide = np.sqrt(mask[:, :, 4:9].sum() / 5 / np.pi)
    center = (placed.min(0) + placed.max(0)) / 2
    size = min(1.0, 1.05 * wide / (np.ptp(placed, axis=0)[[0, 1]].mean() / 2))
    return [('heart', 'Aortic valve', ((placed - center) * size + low).reshape(valve.shape))]


PARTS = (thyroid, parathyroids, salivary, tongue, pharynx, palate, larynx, aortic_valve)
