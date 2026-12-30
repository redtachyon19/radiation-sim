"""Small parts inside and around her organs that no source has, or that come from the HuBMAP organs: bile ducts, the inside of the womb and what holds it,
the insides of the eyes, the inner ears, the tear glands, the bag around the heart and the apron of fat over the bowel.

They are built after everything else. Places are in mm, as on her left side where there are two."""
import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

import extra
import female
from joints import on
from net import WORD, bone, solid_points
from ways import BONES, Room, ball, curve, resample, sweep

flip = lambda points, side: np.asarray(points, float) * [side, 1, 1]
is_bone = lambda name, kind: kind in BONES


def cloud(key):
    return female.added(key).reshape(-1, 3)


def vessel(title):
    return next(c for _, t, c in extra.saved('net') if t.lower() == title.lower()).reshape(-1, 3)


def low_end(points, wide=4):
    return points[points[:, 2] < points[:, 2].min() + wide].mean(0)


def nearest_to(points, goal):
    return points[np.linalg.norm(points - goal, axis=1).argmin()]


def pipe(stops, radii, around=12):
    return sweep(curve(np.asarray(stops, float)), radii, around=around, step=1.5)


def sheet(rows, thick):
    """A closed thin sheet through a grid of points."""
    rows = np.asarray(rows, float)
    a, b = np.gradient(rows, axis=0), np.gradient(rows, axis=1)
    n = np.cross(a, b)
    n /= np.maximum(1e-6, np.linalg.norm(n, axis=-1))[..., None]
    top, low = rows + n * thick / 2, rows - n * thick / 2
    h, w = rows.shape[:2]
    quads = lambda g, turn: (lambda p, q, r, s: np.concatenate([np.stack([p, q, r][::turn], -2).reshape(-1, 3, 3), np.stack([q, s, r][::turn], -2).reshape(-1, 3, 3)]))(g[:-1, :-1], g[1:, :-1], g[:-1, 1:], g[1:, 1:])
    out = [quads(top, 1), quads(low, -1)]
    for edge, turn in ((lambda g: g[0], 1), (lambda g: g[-1], -1), (lambda g: g[:, 0], -1), (lambda g: g[:, -1], 1)):
        out.append(quads(np.stack([edge(top), edge(low)]), -turn))
    return np.concatenate(out)


def beside_bowel(line, room, away, slope):
    """Keeps a duct outside the bowel. Its two ends stay where they are."""
    look = lambda field, p: ndi.map_coordinates(field, (p - room.low).T / room.step - 0.5, order=1, mode='nearest')
    line = resample(curve(np.asarray(line, float)), 1.5)
    hold = np.minimum(1, np.minimum(np.arange(len(line)), np.arange(len(line))[::-1]) / 4)[:, None]
    for _ in range(80):
        out = np.stack([look(f, line) for f in slope], 1)
        out /= np.maximum(0.3, np.linalg.norm(out, axis=1))[:, None]
        line = line + out * np.clip(3.2 - look(away, line), 0, 0.8)[:, None] * hold
        line[1:-1] = 0.6 * line[1:-1] + 0.2 * (line[:-2] + line[2:])
    return line


def bile():
    """From the two halves of the liver and the gallbladder down behind the first part of the small bowel, into its second part."""
    portal = vessel('Portal vein')
    door = portal[portal[:, 2] > portal[:, 2].max() - 6].mean(0)
    sack = solid_points('gallbladder')
    neck = nearest_to(sack, door)
    duct = solid_points('pancreatic duct')
    # The duct of the pancreas ends where the bile comes in.
    gate = duct[duct[:, 0] < duct[:, 0].min() + 4].mean(0)
    start = door + [-7, -4, 0]
    meet = start * [1, 1, 0] + (0.55 * start + 0.45 * gate) * [0, 0, 1] + [-2, 0, 0]
    left, right = vessel('Left branch of portal vein'), vessel('Right branch of portal vein')
    ends = [nearest_to(left, door + [28, -8, 10]) + [0, -4, 3], nearest_to(right, door + [-28, 4, 12]) + [0, -4, 3]]
    middle = (meet + gate) / 2 + [2, 4, 0]
    room = Room(np.minimum(gate, door) - 30, np.maximum(gate, door) + 30)
    away = ndi.gaussian_filter(room.away(lambda n, k: k in ('bowel', 'stomach')), 1.0)
    slope = np.gradient(away)
    free = lambda stops: beside_bowel(stops, room, away, slope)
    # The place where the ducts meet has to be free too.
    trunk = free([start, (start + meet) / 2, meet, middle, gate])
    start, k = trunk[4], np.abs(trunk[:, 2] - meet[2]).argmin()
    meet = trunk[k]
    return [('ducts', 'Left hepatic duct', pipe([ends[0], (ends[0] + start) / 2 + [0, -2, 0], start], [1.2, 1.8])),
            ('ducts', 'Right hepatic duct', pipe([ends[1], (ends[1] + start) / 2 + [0, -2, 0], start], [1.2, 1.8])),
            ('ducts', 'Common hepatic duct', sweep(trunk[4:k + 1], [2.2, 2.4], around=12, step=1.5)),
            ('ducts', 'Cystic duct', sweep(free([neck, neck + (meet - neck) * 0.35 + [0, 2, 3], neck + (meet - neck) * 0.7 + [0, -2, -1], meet]), [2.2, 1.5], around=12, step=1.5)),
            ('ducts', 'Common bile duct', sweep(trunk[k:], [2.8, 2.4], around=12, step=1.5))]


def cavity():
    """The narrow space in the womb: a flat triangle that opens into the tubes above and into the canal of the cervix below."""
    import basin
    body, neck = cloud('uterus'), cloud('cervix')
    outer = female.as_womb(basin.home(female.scene('VH_F_Uterus', 'external_cervical_os').reshape(-1, 3))).mean(0) * [0, 1, 1]
    axis = body.mean(0) * [0, 1, 1] - outer
    axis /= np.linalg.norm(axis)
    along = (body - outer) @ axis
    top, inner = along.max() - 9, ((neck - outer) @ axis).max()
    thin = np.cross([1.0, 0, 0], axis)
    middle = np.median((body - outer) @ thin)
    room = Room(np.minimum(body.min(0), neck.min(0)) - 4, np.maximum(body.max(0), neck.max(0)) + 4, 0.6)
    q = room.points - outer
    t = (q @ axis - inner) / (top - inner)
    wide = 1.6 + 13 * np.clip(t, 0, 1) ** 1.5
    shape = np.maximum(np.maximum(np.abs(room.points[..., 0]) - wide, np.abs(q @ thin - middle * np.clip(q @ axis / inner, 0, 1)) - 1.6), np.maximum(q @ axis - top, inner - 3 - q @ axis))
    canal = np.maximum(np.hypot(room.points[..., 0], q @ thin - middle * np.clip(q @ axis / inner, 0, 1)) - 1.9, np.maximum(q @ axis - inner - 2, -q @ axis - 1))
    return [('cavity', 'Cavity of uterus', room.mesh(np.minimum(shape, canal), 0.5))]


def holds():
    """The bands and the sheet that hold the womb, the tubes and the ovaries."""
    out = []
    womb, neck = cloud('uterus'), cloud('cervix')
    sacrum = bone('sacrum')
    for side in (1, -1):
        w = WORD[side]
        u, c = flip(womb, side), flip(neck, side)
        tube, ovary = flip(cloud(f'tube-{w}'), side), flip(cloud(f'ovary-{w}'), side)
        corner = tube[tube[:, 0] < tube[:, 0].min() + 4].mean(0)
        near, far = nearest_to(ovary, corner), ovary[ovary[:, 2].argmax()]
        out.append(('folds', f'{w} ovarian ligament', pipe(flip([corner + [0, 3, -3], (corner + near) / 2 + [0, 3, -3], near], side), [1.8, 1.6])))
        # Through the wall of the belly beside the large artery, and down to the pubic bone.
        artery = flip(cloud(f'iliac-arteries-{w}'), side)
        ring = low_end(artery) + [3, -9, 6]
        end = on('SIDE hip bone', side, [24, -158, 826]) + [0, -5, 0]
        out.append(('folds', f'{w} round ligament of uterus', pipe(flip([corner + [0, -4, -3], (corner + ring) / 2 + [2, -4, 0], ring, (ring + end) / 2 + [0, -4, 0], end], side), [2.4, 2.0, 1.8, 1.4])))
        out.append(('folds', f'{w} suspensory ligament of ovary', pipe(flip([far, far + [2, 5, 14], nearest_to(artery, far + [0, 0, 36]) + [-7, -2, 0]], side), [2.2, 1.6])))
        back = c[c[:, 1] > np.quantile(c[:, 1], 0.85)]
        back = back[back[:, 0].argmax()]
        face = sacrum[(np.abs(sacrum[:, 0] - 22) < 5) & (np.abs(sacrum[:, 2] - 898) < 5)]
        face = face[face[:, 1].argmin()] + [0, -2, 0]
        bow = (back + face) / 2 + [16, 0, -3]
        out.append(('folds', f'{w} uterosacral ligament', pipe(flip([back, bow, face], side), [2.4, 1.8])))
        # The sheet hangs from the tube and reaches from the edge of the womb to the wall of the pelvis.
        inner = [nearest_to(np.concatenate([u, c]), p + [40, 0, 0]) for p in np.linspace(corner * [0, 1, 1], c.mean(0) * [0, 1, 1] + [0, 0, 2], 9)]
        x = np.linspace(corner[0], tube[:, 0].max() - 3, 9)
        rim = np.array([tube[np.abs(tube[:, 0] - v) < 3].mean(0) for v in x])
        side_ = [on('SIDE hip bone', side, p) + [-9, 0, 0] for p in np.linspace(rim[-1] + [6, 0, 0], c.mean(0) + [40, 6, 4], 9)]
        rows = []
        for k, t in enumerate(np.linspace(0, 1, 9)):
            line = np.array(inner[k]) + np.linspace(0, 1, 9)[:, None] * (np.array(side_[k]) - inner[k])
            rows.append(line + (1 - t) ** 2 * (rim - np.linspace(rim[0], rim[-1], 9)) + [0, 0, -2 * (1 - t)])
        rows = ndi.gaussian_filter(np.array(rows), [1, 1, 0], mode='nearest')
        out.append(('folds', f'{w} broad ligament of uterus', flip(sheet(rows, 1.2), side)))
    return out


def eyes():
    """The insides of a real woman's eyes, set into hers."""
    from place import eyeball
    out = []
    balls = eyeball()
    for side, letter in ((1, 'L'), (-1, 'R')):
        ours = balls.reshape(-1, 3)
        ours = ours[ours[:, 0] * side > 0]
        a, b = ours.min(0), ours.max(0)
        name = f'VH_F_Eye_{letter}'
        shell = np.concatenate([female.scene(name, 'sclera').reshape(-1, 3), female.scene(name, 'cornea_').reshape(-1, 3)])
        c, d = shell.min(0), shell.max(0)
        size = 0.94 * ((b - a) / (d - c)).min()
        put = lambda t: (t - (c + d) / 2) * size + (a + b) / 2
        for pattern, title in (('cornea_[LR]', 'cornea'), ('iris', 'iris'), ('^lens', 'lens of eye'), ('ciliary_body', 'ciliary body'), ('^retina', 'retina'), ('vitreous', 'vitreous body')):
            out.append(('eye parts', f'{WORD[side]} {title}', put(female.scene(name, pattern))))
        # The gland that makes tears lies above the eye, near its outer corner.
        room = Room(*np.sort(flip([a if side > 0 else [-b[0], a[1], a[2]], b if side > 0 else [-a[0], b[1], b[2]]], side), axis=0) + np.array([[-16.0, -8, -8], [16, 16, 18]]), 0.6)
        middle = (a + b) / 2
        q = room.points - middle
        shape = ball(q * [side, 1, 1], [9.0, -1.0, 13.0], [8.0, 6.5, 3.4])
        shape = np.maximum(shape, np.linalg.norm(b - a) / 2 / np.sqrt(3) + 1.0 - np.linalg.norm(q, axis=-1))
        out.append(('glands', f'{WORD[side]} lacrimal gland', room.mesh(np.maximum(shape, np.maximum(0.6 - room.away(is_bone), 2.5 - room.under())), 0.5)))
    return out


# Where the inner ear lies: the start of the snail, inside the bone behind and below the temple.
SNAIL = np.array([24.0, -106.0, 1473.0])


def ears():
    out = []
    for side in (1, -1):
        w = WORD[side]
        hall = SNAIL + [6, 5, 3]
        turn = np.linspace(0, 2.6 * 2 * np.pi, 90)
        r = np.interp(turn, [0, turn[-1]], [3.6, 0.8])
        rise = np.interp(turn, [0, turn[-1]], [0, 4.6])
        tip = np.array([0.55, -0.80, -0.20])
        tip /= np.linalg.norm(tip)
        e = np.cross(tip, [0, 0, 1.0])
        e /= np.linalg.norm(e)
        f = np.cross(tip, e)
        coil = SNAIL + r[:, None] * (np.cos(turn)[:, None] * e + np.sin(turn)[:, None] * f) + rise[:, None] * tip
        out.append(('ear parts', f'{w} cochlea', sweep(flip(coil, side), [1.15, 0.6], around=9, step=0.7)))
        # Three half rings, each at a right angle to the others.
        rings = []
        for axis, start in (([0.7, 0.7, 0], [0, 0, 1.0]), ([0.7, -0.7, 0], [0, 0, 1.0]), ([0, 0.25, 1.0], [0.75, 0.65, 0])):
            axis, start = np.array(axis) / np.linalg.norm(axis), np.array(start) / np.linalg.norm(start)
            other = np.cross(axis, start)
            a = np.linspace(-2.3, 2.3, 40)
            rings.append(sweep(flip(hall + start * 3.0 + 3.1 * (np.cos(a)[:, None] * start + np.sin(a)[:, None] * other), side), 0.6, around=8, step=0.7))
        room = np.concatenate(rings + [sweep(flip([hall + [0, -2.2, 0], hall, hall + [0, 2.0, 0.5]], side), [1.2, 2.0, 1.2], around=10, step=0.7)])
        out.append(('ear parts', f'{w} semicircular canals', room))
        drum = hall + [9, -1, 0]
        chain = [('stapes', [hall + [2.6, -0.5, 0], hall + [5, -0.6, 0.2]], [1.2, 0.4]), ('incus', [hall + [5, -0.6, 0.2], hall + [6, 0.4, 4.2], hall + [6.4, 1.2, 5.6]], [0.4, 1.0, 1.4]),
                 ('malleus', [drum + [-0.6, 0, -1.5], drum + [-1.6, -0.6, 3.6], drum + [-2.2, -0.8, 5.8]], [0.4, 0.8, 1.5])]
        for title, stops, size in chain:
            out.append(('ear parts', f'{w} {title}', sweep(flip(stops, side), size, around=8, step=0.6)))
    return out


def pericardium():
    """The bag around the heart, a little outside it and around the roots of the large vessels."""
    heart = solid_points('wall of heart')
    room = Room(heart.min(0) - 12, heart.max(0) + 14, 1.0)
    away = room.away(lambda n, k: k == 'heart')
    # First it is closed over the dips between the chambers.
    solid = ndi.binary_fill_holes(ndi.distance_transform_edt(away < 9) > 8.5) | (away < 1.5)
    outside = ndi.gaussian_filter(ndi.distance_transform_edt(~solid) - ndi.distance_transform_edt(solid), 1.2)
    shell = np.maximum(outside - 3.4, 1.8 - outside)
    hard = room.away(lambda n, k: k in BONES or k in ('cartilage', 'trachea', 'esophagus', 'arteries', 'veins'))
    return [('linings', 'Pericardium', room.mesh(np.maximum(shell, 0.4 - hard), 0.6))]


def omentum():
    """The apron of fat that hangs from the stomach down in front of the small bowel."""
    room = Room([-95, -225, 905], [95, -95, 1075], 1.5)
    gut = room.solid(lambda n, k: k in ('bowel', 'stomach', 'uterus', 'bladder'))
    wall = room.away(lambda n, k: k in ('muscle', 'tendons') or k in BONES)
    y = room.points[0, :, 0, 1]
    seen = gut.any(1)
    first = np.where(seen, y[gut.argmax(1)], np.nan)
    hole = ~seen
    near = ndi.distance_transform_edt(hole, return_distances=False, return_indices=True)
    front = ndi.grey_erosion(first[tuple(near)], 7)
    front = ndi.gaussian_filter(front, 4)[:, None, :] - 2.5
    x, z = room.points[..., 0], room.points[..., 2]
    edge = np.maximum(np.abs(x) / 78, 0) ** 3 + np.clip((1035 - z) / 105, 0, None) ** 3
    field = np.maximum(np.abs(room.points[..., 1] - front) - 2.2, np.maximum((edge - 1) * 25, z - 1062))
    field = np.maximum(field, np.maximum(-0.8 - wall, -1.5 - room.away(gut)))
    return [('linings', 'Greater omentum', room.mesh(field, 1.0))]


PARTS = (bile, cavity, holds, eyes, ears, pericardium, omentum)
