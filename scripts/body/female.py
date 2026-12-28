from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[2] / '.cache'
HUBMAP = ROOT / 'HuBMAP'
SOLE = -14.0
TALL = 0.97
LEVELS = np.array([-14, 60, 140, 260, 340, 420, 520, 620, 720, 790, 870, 940, 1000, 1060, 1120, 1200, 1280, 1340, 1385, 1430, 1470, 1660.0])
SCALES = {
    'skin': ([.91, .90, .88, .92, .92, .94, .97, 1.02, 1.05, 1.06, 1.06, 1.04, .97, .90, .89, .89, .91, .92, .92, .88, .955, .955],
             [.91, .92, .90, .93, .93, .94, .97, 1.01, 1.04, 1.04, 1.02, .97, .91, .87, .88, .89, .89, .89, .88, .87, .955, .955]),
    'bone': ([.91, .90, .90, .92, .92, .94, .97, 1.02, 1.05, 1.06, 1.06, 1.05, .98, .90, .885, .885, .905, .92, .92, .89, .955, .955],
             [.91, .92, .92, .93, .93, .94, .95, .96, .97, .97, .96, .93, .89, .86, .865, .88, .88, .88, .88, .88, .955, .955]),
}
SCALES['muscle'] = ([x - d for x, d in zip(SCALES['bone'][0], [0] * 8 + [.02, .05, .06, .05, .03, .02] + [.015] * 5 + [0] * 3)],
                    [y - d for y, d in zip(SCALES['bone'][1], [0] * 8 + [.02, .05, .05, .03, .02] + [.015] * 6 + [0] * 3)])
ARM = {'skin': 0.86, 'bone': 0.90, 'muscle': 0.80}
LEG = {'skin': 1.0, 'bone': 0.93, 'muscle': 0.85}
KEEP_OUT = ('prostate', 'testes', 'reproductive', 'urethra')
NIPPLES = np.array([[91.0, 0, 1176.0], [-91.0, 0, 1176.0]])

ADDED = {
    'uterus': ('VH_F_Uterus', r'wall|body|fundus|segment|cornua', 'uterus', 'Uterus'),
    'cervix': ('VH_F_Uterus', r'cervix', 'cervix', 'Cervix'),
    'tube-left': ('VH_F_Fallopian_Tube_L', r'.', 'tubes', 'Left fallopian tube'),
    'tube-right': ('VH_F_Fallopian_Tube_R', r'.', 'tubes', 'Right fallopian tube'),
    'ovary-left': ('VH_F_Ovary_L', r'.', 'ovaries', 'Left ovary'),
    'ovary-right': ('VH_F_Ovary_R', r'.', 'ovaries', 'Right ovary'),
    'lobes-left': ('3d-vh-f-mammary-gland-l', r'lobes', 'glandular', 'Left milk glands'),
    'lobes-right': ('3d-vh-f-mammary-gland-r', r'lobes', 'glandular', 'Right milk glands'),
    'ducts-left': ('3d-vh-f-mammary-gland-l', r'ducts|sinuses', 'glandular', 'Left milk ducts'),
    'ducts-right': ('3d-vh-f-mammary-gland-r', r'ducts|sinuses', 'glandular', 'Right milk ducts'),
    'vagina': (None, None, 'vagina', 'Vagina'),
    'urethra': (None, None, 'urethra', 'Urethra'),
}
FEATURES = [
    ((0, -200, 1494), (9, 10, 9), (0, 3.2, 1.6)),
    ((14, -186, 1488), (7, 9, 8), (-2.6, 0.8, 0.6)),
    ((9, -182, 1514), (6, 10, 14), (-1.4, 0.6, 0)),
    ((0, -180, 1530), (7, 12, 10), (0, 1.4, 0)),
    ((30, -176, 1556), (18, 12, 7), (0, 2.6, 0.8)),
    ((0, -178, 1580), (34, 16, 18), (0, -1.6, 0)),
    ((0, -192, 1474), (18, 9, 5), (0, -1.6, 0.7)),
    ((0, -192, 1463), (16, 9, 5), (0, -2.4, -0.8)),
    ((50, -128, 1446), (14, 28, 18), (-5.0, 0, 2.0)),
    ((24, -172, 1436), (12, 16, 12), (-3.0, 1.5, 1.5)),
    ((0, -184, 1432), (14, 14, 10), (0, 1.5, 3.0)),
    ((50, -146, 1502), (13, 18, 11), (1.8, -1.4, 0.5)),
    ((36, -160, 1470), (12, 16, 13), (-1.6, 0.8, 0)),
]
EYE = np.array([28.5, -157.0, 1527.5])


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def tall(z):
    return SOLE + (np.asarray(z, float) - SOLE) * TALL


def untall(z):
    return SOLE + (np.asarray(z, float) - SOLE) / TALL


@lru_cache
def frame():
    from solids import LOW, SHAPE, STEP
    data = np.load(ROOT / 'body/male/tissues.npz')
    body, arm = data['body'], data['arm']
    x = LOW[0] + np.arange(SHAPE[0]) + 0.5
    y = LOW[1] + np.arange(SHAPE[1]) + 0.5
    z = LOW[2] + (np.arange(SHAPE[2]) + 0.5) * STEP[2]
    trunk = body & ~arm
    right = x > 0

    def middle(mask, axis):
        along = mask.sum(1 if axis == 0 else 0).astype(float)
        return (along * (x if axis == 0 else y)[:, None]).sum(0) / np.maximum(1, along.sum(0)), mask.any((0, 1))

    def curve(mask, axis, sigma):
        value, there = middle(mask, axis)
        return ndi.gaussian_filter1d(np.interp(z, z[there], value[there]), sigma, mode='nearest')

    left_arm, left_leg = arm & right[:, None, None], trunk & right[:, None, None]
    lines = dict(z=z, back=curve(trunk, 1, 12), armX=curve(left_arm, 0, 10), armY=curve(left_arm, 1, 10))
    low = left_leg.copy()
    low[:, :, z > 740] = False
    lines['legX'], lines['legY'] = curve(low, 0, 8), curve(low, 1, 8)
    small = np.where(body[2::4, 2::4, 1::2], np.where(arm[2::4, 2::4, 1::2], 2, 1), 0)
    near = ndi.distance_transform_edt(small == 0, return_distances=False, return_indices=True)
    weight = ndi.gaussian_filter((small[tuple(near)] == 2).astype(np.float32), 2.2)
    return lines, weight, LOW + STEP * [2.5, 2.5, 1.5]


def warp(points, tissue):
    lines, weight, corner = frame()
    x, y, z = points.T.astype(float)
    side = np.where(x < 0, -1.0, 1.0)
    at = lambda name: np.interp(z, lines['z'], lines[name])
    grown = lambda name, axis: np.interp(z, LEVELS, SCALES[name][axis])
    back = at('back')
    trunk = np.stack([x * grown(tissue, 0), back + (y - back) * grown(tissue, 1)], 1)
    if tissue != 'skin':
        cx, cy = side * at('legX'), at('legY')
        own = np.stack([cx * grown('skin', 0) + (x - cx) * grown('skin', 0) * LEG[tissue], back + (cy - back) * grown('skin', 1) + (y - cy) * grown('skin', 1) * LEG[tissue]], 1)
        limb = (1 - smooth(640, 800, z))[:, None] * smooth(60, 130, z)[:, None]
        trunk += limb * (own - trunk)
    cx, cy = side * at('armX'), at('armY')
    hand = 1 - smooth(780, 880, z)
    size = ARM[tissue] + hand * (0.92 - ARM[tissue])
    spread = np.interp(z, [700, 1000, 1300], [0.90, 0.905, 0.92])
    limb = np.stack([cx * spread + (x - cx) * size, back + (cy - back) * 0.93 + (y - cy) * size], 1)
    cell = ((points - corner) / [4, 4, 4]).T
    w = ndi.map_coordinates(weight, cell, order=1, mode='nearest')[:, None]
    flat = trunk + w * (limb - trunk)
    return np.column_stack([flat, tall(z)])


def features(points):
    out = points.astype(float).copy()
    for center, spread, shift in FEATURES:
        for side in ((1,) if center[0] == 0 else (1, -1)):
            c, s = np.array(center, float) * [side, 1, 1], np.array(shift, float) * [side, 1, 1]
            out += np.exp(-0.5 * (((points - c) / spread) ** 2).sum(1))[:, None] * s
    for side in (1, -1):
        away = points - EYE * [side, 1, 1]
        out += 0.09 * away * np.exp(-0.5 * (np.linalg.norm(away, axis=1) / 15) ** 4)[:, None]
    return out


def scene(name, pattern):
    import re

    import trimesh
    found = trimesh.load(HUBMAP / f'{name}.glb')
    corners = []
    for node in found.graph.nodes_geometry:
        if re.search(pattern, node.removeprefix('VH_F_')):
            place, geometry = found.graph[node]
            corners.append(trimesh.transform_points(found.geometry[geometry].vertices, place)[found.geometry[geometry].faces] * 1000)
    corners = np.concatenate(corners)
    return np.stack([corners[..., 0], -corners[..., 2], corners[..., 1]], -1)


def landmarks(pubis, sacrum, middle):
    low = pubis[np.abs(pubis[:, 0] - middle) < 14].mean(0)
    line = sacrum[np.abs(sacrum[:, 0] - middle) < 12]
    top = line[line[:, 2] > line[:, 2].max() - 45]
    return low, top[top[:, 1].argmin()]


@lru_cache
def pelvic_frame():
    from parts import named, raw
    bones = [warp(raw(f).reshape(-1, 3), 'bone') for f in named('hip bone')]
    ours = landmarks(np.concatenate(bones), warp(raw(named('sacrum')[0]).reshape(-1, 3), 'bone'), 0)
    pubis = scene('VH_F_Pelvis', r'pubis').reshape(-1, 3)
    theirs = landmarks(pubis, scene('VH_F_Pelvis', r'sacrum').reshape(-1, 3), -9)
    a, b = theirs[1] - theirs[0], ours[1] - ours[0]
    turn = np.arctan2(b[2], b[1]) - np.arctan2(a[2], a[1])
    size = np.hypot(*b[1:]) / np.hypot(*a[1:])
    spin = np.array([[1, 0, 0], [0, np.cos(turn), -np.sin(turn)], [0, np.sin(turn), np.cos(turn)]])
    return theirs[0], ours[0], spin, size


def in_pelvis(points):
    from_, to, spin, size = pelvic_frame()
    local = (points - from_ - [-3.0, 0, 0]) @ spin.T
    local[..., 1:] *= size
    return (local - [0, 35, 14]) * 1.28 + [0, 45, 16] + to * [0, 1, 1]


def tube(path, radii, around=28):
    path, radii = np.asarray(path, float), np.asarray(radii, float)
    steps = np.linspace(0, len(path) - 1, 40)
    line = np.stack([np.interp(steps, np.arange(len(path)), path[:, i]) for i in range(3)], 1)
    line = ndi.gaussian_filter1d(line, 2, axis=0, mode='nearest')
    r = np.stack([np.interp(steps, np.arange(len(path)), radii[:, i]) for i in range(2)], 1)
    along = np.gradient(line, axis=0)
    along /= np.linalg.norm(along, axis=1)[:, None]
    across = np.array([1.0, 0, 0])
    other = np.cross(along, across)
    a = np.linspace(0, 2 * np.pi, around, endpoint=False)
    rings = line[:, None] + r[:, None, :1] * np.cos(a)[None, :, None] * across + r[:, None, 1:] * np.sin(a)[None, :, None] * other[:, None]
    out = []
    for i in range(len(line) - 1):
        for j in range(around):
            p, q, s, t = rings[i, j], rings[i, (j + 1) % around], rings[i + 1, j], rings[i + 1, (j + 1) % around]
            out += [[p, s, q], [q, s, t]]
    for ring, center, flip in ((rings[0], line[0], False), (rings[-1], line[-1], True)):
        for j in range(around):
            p, q = ring[j], ring[(j + 1) % around]
            out.append([center, q, p] if flip else [center, p, q])
    return np.array(out)


@lru_cache
def womb():
    corners = in_pelvis(scene('VH_F_Uterus', ADDED['uterus'][1])).reshape(-1, 3)
    neck = in_pelvis(scene('VH_F_Uterus', 'cervix')).reshape(-1, 3)
    points = np.concatenate([corners, neck])
    center = points.mean(0)
    values, axes = np.linalg.eigh(np.cov((points - center).T))
    reach = np.abs((points - center) @ axes).max(0)
    mouth = neck[neck[:, 2].argsort()[:60]].mean(0)
    return center, axes, reach + 4, mouth


def make_room(points, strength=1.0):
    center, axes, reach, _ = womb()
    local = (points - center) @ axes / reach
    r = np.linalg.norm(local, axis=1)
    target = np.where(r < 1.7, 1 + r * 0.7 / 1.7, r)
    grow = 1 + strength * (target / np.maximum(r, 1e-6) - 1)
    return center + (local * np.minimum(grow, 6)[:, None] * reach) @ axes.T


BLADDER = np.array([[-37.0, -139, 757], [37, -105, 812]])
INTROITUS = np.array([0.0, -101.0, 727.0])


def added(key):
    model, pattern, kind, _ = ADDED[key]
    if key == 'vagina':
        mouth = womb()[3]
        return tube([mouth + [0, 0, 6], mouth, mouth * 0.5 + INTROITUS * 0.5 + [0, 4, 0], INTROITUS], [[13, 9], [14, 8], [13, 6], [9, 5]])
    if key == 'urethra':
        return tube([[0, -112, 768], [0, -114, 750], [0, -116, 730]], [[3.5, 3.5]] * 3, 16)
    corners = scene(model, pattern)
    if kind == 'glandular':
        side = 1 if key.endswith('left') else -1
        nipple = scene(model, 'nipple').reshape(-1, 3).mean(0)
        tip = NIPPLES[0 if side > 0 else 1] * [1, 0, 1] + [0, breast_tip(), 0]
        local = (corners - nipple) * [0.95, 0.78, 0.86]
        return local + tip + [0, 3, 0]
    if kind in ('uterus', 'cervix'):
        import trimesh
        hull = trimesh.convex.convex_hull(corners.reshape(-1, 3))
        corners = trimesh.remesh.subdivide_loop(hull.vertices, hull.faces, 1)
        corners = corners[0][corners[1]]
    return in_pelvis(corners)


def bust(body):
    from solids import LOW, SHAPE
    from tissues import height, layer
    x = LOW[0] + np.arange(SHAPE[0]) + 0.5
    ks = np.arange(layer(1080), layer(1330))
    chest = body[:, :, ks]
    face = np.where(chest.any(1), LOW[1] + np.argmax(chest, 1), np.nan)
    known = ndi.distance_transform_edt(np.isnan(face), return_distances=False, return_indices=True)
    face = ndi.gaussian_filter(face[tuple(known)], (5, 3))
    lift = np.zeros_like(face)
    for side in (1, -1):
        u = (side * x[:, None] - 84) / np.where(side * x[:, None] > 84, 60, 66)
        w = height(ks)[None] - 1186
        w = np.where(w > 0, w / 92, w / 50)
        lift = np.maximum(lift, 47 * np.clip(1 - u ** 2 - w ** 2, 0, 1) ** 0.72)
    lift = ndi.gaussian_filter(lift, (2, 1))
    level = np.argmin(np.abs(height(ks) - NIPPLES[0, 2]))
    tip = np.mean([(face - lift)[int(p - LOW[0]), level] for p in NIPPLES[:, 0]])
    return ks, face, lift, float(tip)


@lru_cache
def breast_tip():
    from parts import named, raw
    from solids import SHAPE, solid
    first, mask = solid(warp(raw(named('skin')[0]).reshape(-1, 3), 'skin').reshape(-1, 3, 3))
    body = np.zeros(SHAPE, bool)
    body[tuple(slice(a, a + n) for a, n in zip(first, mask.shape))] = mask
    return bust(body)[3]


def place(name, kind, corners):
    points = corners.reshape(-1, 3)
    if name in ADDED:
        return corners
    if kind in ('skin', 'hair', 'eyes'):
        points = features(points)
    tissue = 'skin' if kind in ('skin', 'hair') else 'muscle' if kind in ('muscle', 'tendons') else 'bone'
    points = warp(points, tissue)
    if kind == 'bladder':
        low, high = points.min(0), points.max(0)
        points = BLADDER[0] + (points - low) / (high - low) * (BLADDER[1] - BLADDER[0])
    if kind == 'ureters':
        points[:, 2] -= 16 * (1 - smooth(800, 850, points[:, 2]))
    if kind == 'bowel':
        points = make_room(points)
    if kind == 'rectum':
        points = make_room(points, 0.7)
    if kind == 'pelvis':
        below = 1 - smooth(730, 790, points[:, 2])
        points[:, 0] += np.sign(points[:, 0]) * 7 * below * smooth(6, 25, np.abs(points[:, 0]))
    return points.reshape(corners.shape)


def fill(mask):
    for k in range(mask.shape[2]):
        mask[:, :, k] = ndi.binary_fill_holes(mask[:, :, k])
    return mask


def sculpt(body):
    from parts import named, raw
    from solids import LOW, SHAPE, STEP, solid
    from tissues import closing, layer
    x = LOW[0] + np.arange(SHAPE[0]) + 0.5
    y = LOW[1] + np.arange(SHAPE[1]) + 0.5
    z = LOW[2] + (np.arange(SHAPE[2]) + 0.5) * STEP[2]
    limits = slice(layer(640), layer(880))
    extra = np.zeros(SHAPE, bool)
    for name in ('testis', 'epididymis', 'penis'):
        for file in named(name):
            first, mask = solid(warp(raw(file).reshape(-1, 3), 'skin').reshape(-1, 3, 3))
            box = tuple(slice(a, a + n) for a, n in zip(first, mask.shape))
            extra[box] |= mask
    front = y < -100
    extra[:, ~front] = False
    near = ndi.distance_transform_edt(~extra[:, :, limits], sampling=STEP) < 9
    near[:, y > -88] = False
    part = body[:, :, limits]
    part[near] = False
    crotch = 727.0
    middle = np.abs(x) < 60
    for k in range(limits.start, limits.stop):
        s = body[:, :, k]
        if z[k] > crotch:
            edge = [np.argmax(s[i]) for i in (int(-58 - LOW[0]), int(58 - LOW[0]))]
            base = LOW[1] + np.mean(edge)
            swell = 15 * smooth(crotch, 765, z[k]) * (1 - smooth(800, 880, z[k])) + 4
            line = base - swell * (1 - (x / 60) ** 2).clip(0) ** 1.0 + 26 * (1 - smooth(crotch, 757, z[k])) * (1 - np.abs(x) / 60).clip(0) ** 0.7
            was = LOW[1] + np.argmax(body[:, :, k], 1)
            line = line + smooth(785, 835, z[k]) * (was - line)
            s[middle] = (y[None] >= line[middle][:, None]) & (y[None] < 0) | (s[middle] & (y[None] >= -60))
        else:
            gap = 4 + 0.15 * (crotch - z[k])
            base = LOW[1] + np.mean([np.argmax(s[int(v - LOW[0])]) for v in (-62, 62)])
            away = np.clip(91 - np.abs(x), 0, 87)
            drop = (88 - np.sqrt(88 ** 2 - away ** 2) - 5) * (1 - 0.6 * smooth(695, crotch, z[k]))
            s[middle] &= y[None] >= (base + drop)[middle][:, None]
            for side in (x > gap, x < -gap):
                leg = np.zeros_like(s)
                leg[side] = s[side]
                marks, n = ndi.label(leg)
                if n > 1:
                    leg = marks == 1 + np.argmax(np.bincount(marks.ravel())[1:])
                leg = ndi.binary_fill_holes(closing(leg, 14))
                s[side] = leg[side]
            s[np.abs(x) <= gap] = False
    part = body[:, :, limits]
    soft = ndi.gaussian_filter(part.astype(np.float32), (3.2, 3.2, 1.8)) > 0.5
    blend = (np.abs(x)[:, None, None] < 75) & (y[None, :, None] < -55)
    part[:] = np.where(blend, soft, part)

    k0, k1 = layer(716), layer(776)
    local = body[:, :, k0:k1]
    away = ndi.distance_transform_edt(~local, sampling=STEP) - ndi.distance_transform_edt(local, sampling=STEP)
    X, Y, Z = np.meshgrid(x, y, z[k0:k1], indexing='ij', sparse=True)
    zone = smooth(720, 730, Z) * (1 - smooth(752, 772, Z)) * smooth(-150, -138, Y) * (1 - smooth(-84, -72, Y))
    fold = 5.0 * np.exp(-((np.abs(X) - 9.5) / 5.5) ** 2) + 2.0 * np.exp(-((np.abs(X) - 3.6) / 1.8) ** 2) - 8.0 * np.exp(-(X / 1.7) ** 2)
    local[:] = np.where(zone > 0.02, away < fold * zone, local)

    ks, face, lift, _ = bust(body)
    top = face - lift
    line = y[None, :, None]
    added = (line >= top[:, None]) & (line <= face[:, None] + 9) & (lift[:, None] > 1.5)
    for px, _, pz in NIPPLES:
        dot = np.hypot(x[:, None] - px, z[ks][None] - pz) < 5.5
        added |= (line >= (top - 6)[:, None]) & (line <= top[:, None]) & dot[:, None]
    print('breast litres', round(float((added & ~body[:, :, ks]).sum()) * 2e-6, 2))
    body[:, :, ks] |= added
    return body


def source_place(k):
    from solids import LOW, SHAPE
    from tissues import height
    z = float(untall(height(k)))
    back = np.interp(z, frame()[0]['z'], frame()[0]['back'])
    wide, deep = (np.interp(z, LEVELS, s) for s in SCALES['bone'])
    x = (LOW[0] + np.arange(SHAPE[0]) + 0.5) / wide
    y = back + (LOW[1] + np.arange(SHAPE[1]) + 0.5 - back) / deep
    return x[:, None], y[None, :], z


def vulva(points):
    x, y, z = points.T
    r = np.hypot(x / 14, (z - 743) / 23)
    return 0.7 * (1 - smooth(0.75, 1.3, r)) * (1 - smooth(-90, -80, y)) * smooth(716, 726, z)


def hair_shape(mask, low, step, line_noise):
    from skimage import measure
    shape = np.array([272, 330, 440])
    corner = np.array([-136.0, -232.0, 1216.0])
    grid = np.zeros(shape, bool)
    from parts import named, raw
    import solids
    keep = (solids.LOW, solids.STEP, solids.SHAPE)
    solids.LOW, solids.STEP, solids.SHAPE = corner, np.ones(3), tuple(int(n) for n in shape)
    try:
        skin = next(f for f in named('skin'))
        first, body = solids.solid(features(raw(skin).reshape(-1, 3)).reshape(-1, 3, 3))
    finally:
        solids.LOW, solids.STEP, solids.SHAPE = keep
    grid[tuple(slice(a, a + n) for a, n in zip(first, body.shape))] = body
    grid = fill(ndi.binary_closing(grid, iterations=2))
    inside = np.pad(grid, 45, mode='edge')
    hull = ndi.distance_transform_edt(ndi.distance_transform_edt(~inside) <= 38) > 38
    hull = hull[45:-45, 45:-45, 45:-45] | grid
    outside = ndi.gaussian_filter(ndi.distance_transform_edt(~hull) - ndi.distance_transform_edt(hull), 1.0)
    near = np.argwhere((outside < 26) & ~grid)
    points = corner + near + 0.5
    x, y, z = points.T
    turn = np.degrees(np.arctan2(np.abs(x), -(y + 88)))
    line = np.interp(turn, [0, 14, 30, 46, 56, 64, 74, 86, 98, 180], [1607, 1606, 1600, 1578, 1548, 1512, 1440, 1350, 1262, 1244])
    ripple = line_noise(points, (3, 3, 9), 5)
    above = z - line + 5 * ripple * (z < 1330)
    cap = smooth(1470, 1600, z)
    length = 13 + 3 * cap - 2.5 * smooth(1500, 1440, z)
    edge = smooth(-1, 9 + 22 * smooth(1480, 1560, z), above) ** 0.8
    wave = turn * 1.0 + 7 * np.sin(z / 27 + turn / 40) * (1 - cap)
    strands = 0.9 * np.sin(wave / 1.25) + 0.7 * np.sin(wave / 3.1 + 0.8) + 0.5 * line_noise(points, (3, 3, 30), 7)
    fan = np.arctan2(y + 95, np.abs(x) + 14) * 26
    strands = strands * (1 - smooth(1590, 1622, z)) + smooth(1590, 1622, z) * (0.8 * np.sin(fan / 1.1) + 0.6 * np.sin(fan / 2.7))
    parting = 6.5 * np.exp(-(x / 2.2) ** 2) * smooth(-20, -60, y + 40) * smooth(1595, 1612, z)
    side = 1 - 0.25 * np.exp(-((turn - 75) / 14) ** 2)
    field = np.full(shape, -4.0, np.float32)
    field[tuple(near.T)] = np.clip(np.where(above > -2, length * edge * side + strands * edge - parting - outside[tuple(near.T)], -4), -4, 4)
    deep = grid & (ndi.distance_transform_edt(grid) < 3)
    field[deep] = np.where(ndi.maximum_filter(field, 5)[deep] > 0, 0.5, -4)
    field = ndi.gaussian_filter(field, 0.75)
    points, faces, _, _ = measure.marching_cubes(field, 0.0)
    points = corner + points + 0.5
    marks = faces[:, ::-1]
    return points, marks


def tuft(body, line_noise):
    from skimage import measure
    from solids import LOW, STEP
    from tissues import layer
    k0, k1 = layer(735), layer(830)
    i0, j1 = int(-70 - LOW[0]), int(-70 - LOW[1])
    part = body[i0:i0 + 140, :j1, k0:k1]
    fine = np.repeat(part, 2, axis=2)
    away = ndi.gaussian_filter(ndi.distance_transform_edt(~fine) - ndi.distance_transform_edt(fine), 1)
    corner = np.array([LOW[0] + i0, LOW[1], LOW[2] + 2 * k0])
    near = np.argwhere(np.abs(away) < 8)
    p = corner + near + 0.5
    width = np.interp(p[:, 2], [742, 760, 790, 806], [13, 22, 46, 52])
    edge = smooth(1.0, 0.72, np.abs(p[:, 0]) / width) * smooth(738, 750, p[:, 2]) * smooth(812, 800, p[:, 2]) * (p[:, 1] < -112)
    curl = line_noise(p, (2.0, 2.0, 2.0), 41) + 0.6 * line_noise(p, (1.2, 1.2, 1.2), 42)
    field = np.full(away.shape, -4.0, np.float32)
    field[tuple(near.T)] = np.clip(edge * (2.6 + 1.6 * curl) - 0.6 - away[tuple(near.T)], -4, 4)
    field[away < -3] = -4
    field[tuple(near[edge < 0.05].T)] = -4
    points, faces, _, _ = measure.marching_cubes(ndi.gaussian_filter(field, 0.5), 0.0)
    return corner + points + 0.5, faces[:, ::-1]
