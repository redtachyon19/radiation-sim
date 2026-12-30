"""Puts the source's skeleton into the woman. Bones do not bend, so each one is only turned, moved and sized between the joints it connects.
The trunk follows one gentle change of proportions."""
from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi

from human import base, joint, our_joints, person, skeleton, turn
from female import smooth
from parts import raw, source_parts

KINDS = ('skull', 'teeth', 'gums', 'nose', 'larynx', 'cartilage', 'discs', 'spine', 'ribs', 'pelvis', 'femurs', 'legs', 'arms')
# How wide her rib cage is next to his, from the waist up to the neck. Heights are in the source body.
WIDTH = np.array([[1000, 0.74], [1040, 0.73], [1080, 0.74], [1120, 0.765], [1160, 0.805], [1200, 0.835], [1240, 0.85], [1330, 0.85], [1400, 0.82]])
PELVIS, TILT = np.array([0.95, 0.93, 0.93]), 0.12
ARM, LEG, SHIN = 0.76, 0.87, 0.8
FINGERS = (('second', 'index finger', 2), ('third', 'middle finger', 3), ('fourth', 'ring finger', 4), ('fifth', 'little finger', 5))
TOES = (('first', 'big toe', 1), ('second', 'second toe', 2), ('third', 'third toe', 3), ('fourth', 'fourth toe', 4), ('fifth', 'little toe', 5))
CARPALS = ('scaphoid', 'lunate', 'triquetral', 'pisiform', 'trapezium', 'trapezoid', 'capitate', 'hamate')


@lru_cache
def files():
    return {name: file for file, name, kind in source_parts() if kind in KINDS and 'pubic' not in name}


@lru_cache(None)
def cloud(name):
    return raw(files()[name]).reshape(-1, 3).astype(float)


def ends(points, reference):
    """The two ends of a long bone. The one closer to the reference comes first."""
    axis = np.linalg.svd(points[::3] - points[::3].mean(0), full_matrices=False)[2][0]
    t = points @ axis
    a, b = points[t < np.quantile(t, 0.06)].mean(0), points[t > np.quantile(t, 0.94)].mean(0)
    return (a, b) if np.linalg.norm(a - reference) < np.linalg.norm(b - reference) else (b, a)


def between(a, b, to_a, to_b, thick, guide=np.eye(3)):
    """Carries the line from a to b onto the line from to_a to to_b. The guide says which way the bone faces."""
    along, goal = b - a, to_b - to_a
    length = np.linalg.norm(along)
    u = along / length
    facing = turn(guide @ u, goal) @ guide
    change = facing @ (thick * np.eye(3) + (np.linalg.norm(goal) / length - thick) * np.outer(u, u))
    return change, to_a - change @ a


def together(a, b):
    """The best turn, size and move that carries the points a onto b."""
    ca, cb = a.mean(0), b.mean(0)
    u, s, v = np.linalg.svd((b - cb).T @ (a - ca))
    flip = np.array([1, 1, np.sign(np.linalg.det(u @ v))])
    facing = (u * flip) @ v
    size = (s * flip).sum() / ((a - ca) ** 2).sum()
    return facing, size, (size * facing, cb - size * facing @ ca)


def use(move, points):
    return points @ move[0].T + move[1]


@lru_cache
def outlines():
    """The front and back of both bodies along the middle, where breasts do not matter, and the change of height between them."""
    from fit import FILE
    from mesh import normals_of
    before, after = np.load(FILE)['points'], person('female')
    _, _, quads, _, groups = base()
    quads = quads[groups == 'body']
    _, order, weights = skeleton()
    limb = weights[:, [i for i, n in enumerate(order) if any(w in n for w in ('arm', 'wrist', 'finger', 'metacarpal', 'leg', 'foot', 'toe'))]].sum(1)
    used = np.unique(quads)
    used = used[(limb[used] < 0.5) & (np.abs(before[used, 0]) < 9) & (before[used, 2] > 840)]
    faces = normals_of(before, quads)[used, 1]
    back = used[(faces > 0.35) & (before[used, 2] < 1460)]
    front = used[(faces < -0.35) & (before[used, 2] < 1385)]

    def line(points, ids):
        z = np.arange(840, 1500, 5.0)
        order = points[ids, 2].argsort()
        y = np.interp(z, points[ids, 2][order], points[ids, 1][order])
        return lambda at: np.interp(at, z, ndi.gaussian_filter1d(y, 5, mode='nearest'))

    hip, neck = our_joints()['upperleg01.L head'], our_joints()['upperarm01.L head']
    pairs = np.concatenate([np.stack([before[ids, 2], after[ids, 2]], 1) for ids in (front, back)])
    pairs = np.concatenate([pairs, np.repeat([[hip[2], joint(after, 'upperleg01.L head')[2]], [neck[2], joint(after, 'upperarm01.L head')[2]]], 12, 0)])
    rise = np.polynomial.Polynomial.fit(*pairs.T, 3)
    return line(before, front), line(before, back), line(after, front), line(after, back), rise


def under(points):
    """How deep points lie under her skin, and which way is inward."""
    from place import CELL, CORNER, depth
    field, slope = depth(False)
    at = ((points - CORNER) / CELL - 0.5).T
    look = lambda f: ndi.map_coordinates(f, at, order=1, mode='nearest')
    inward = np.stack([look(s) for s in slope], 1)
    return look(field), inward / np.maximum(0.3, np.linalg.norm(inward, axis=1))[:, None]


TEETH = ('central secondary incisor', 'lateral secondary incisor', 'secondary canine', 'first secondary premolar', 'second secondary premolar', 'first secondary molar', 'second secondary molar')


@lru_cache
def face():
    """Where the model has the tip of each tooth, front to back, and the joints of its neck."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    import panam
    model = panam.load()
    parts, joints = panam.placed(model)
    body, quads = parts['body'], model['body_quads'][model['body_material'] == model['body_materials'].tolist().index('FACE---teeth')]
    edges = np.concatenate([quads[:, [0, 1]], quads[:, [1, 2]], quads[:, [2, 3]]])
    label = connected_components(coo_matrix((np.ones(len(edges)), edges.T), shape=(len(body),) * 2))[1]
    used = np.unique(quads)
    teeth = [body[used[label[used] == k]] for k in np.unique(label[used])]
    teeth = [t for t in teeth if t[:, 0].mean() > 0]
    middle = np.array([(t.min(0) + t.max(0)) / 2 for t in teeth])
    above = middle[:, 2] > 1427.4 + 0.19 * (middle[:, 1] + 175)
    out = {}
    for jaw, mine, sign in (('upper', above, 1), ('lower', ~above, -1)):
        ids = np.flatnonzero(mine)
        # The model has wisdom teeth and the source does not.
        assert len(ids) == len(TEETH) + 1, (jaw, len(ids))
        ids = ids[np.arctan2(middle[ids, 0], -132 - middle[ids, 1]).argsort()][:len(TEETH)]
        out[jaw] = np.array([tip(teeth[i], sign) for i in ids])
    return out, joints


def tip(tooth, sign):
    height = sign * tooth[:, 2]
    return tooth[height < height.min() + 1.5].mean(0)


def bend(points, v, middle):
    """Sizes and places the points, with a slight and even change of proportions from front to back and top to bottom."""
    x, y, z = ((points - middle) / 50).T
    terms = np.stack([np.ones_like(y), y, z, y * y, y * z, z * z], 1)
    return np.stack([50 * x * (v[0] + v[1] * y + v[2] * z + v[15] * x * x), terms @ v[3:9], terms @ v[9:15]], 1)


@lru_cache
def cheeks():
    """How far out the skin of the face lies from the middle, over a grid of depths and heights. The ears are left out."""
    from place import skin
    points = skin()[0]
    y, z = np.arange(-180, -60, 5.0), np.arange(1395, 1530, 5.0)
    points = points[(points[:, 2] > 1380) & (points[:, 2] < 1545) & (points[:, 1] < -60) & (np.abs(points[:, 0]) < 72)]
    wide = np.zeros((len(y), len(z)))
    for i, j in np.ndindex(wide.shape):
        near = (np.abs(points[:, 1] - y[i]) < 6) & (np.abs(points[:, 2] - z[j]) < 6)
        wide[i, j] = np.abs(points[near, 0]).max() if near.any() else np.nan
    wide[np.isnan(wide)] = 0
    return y, z, ndi.gaussian_filter(np.maximum(wide, ndi.grey_dilation(wide, 3) * (wide == 0)), 0.7)


def flesh(points):
    """How much lies between each point and the skin straight out to the side."""
    y, z, wide = cheeks()
    at = [(points[:, 1] - y[0]) / 5, (points[:, 2] - z[0]) / 5]
    return ndi.map_coordinates(wide, at, order=1, mode='nearest') - np.abs(points[:, 0])


def fit_bend(middle, start, marks, outer, goal, loose=0.8, firm=0.35, hold=1.0, sides=None, cheek=9.0):
    """Finds the change that puts each mark on its goal while the outer points stay under the skin."""
    from scipy.optimize import least_squares

    def miss(v):
        d = under(bend(outer, v, middle))[0] - goal
        parts = [hold * np.where(d < 0, 2.5, loose) * d / np.sqrt(len(d))]
        parts += [weight * (bend(a, v, middle) - b).ravel() / np.sqrt(len(a)) for a, b, weight in marks]
        if sides is not None:
            parts.append(5.0 * (flesh(bend(sides, v, middle)) - cheek) / np.sqrt(len(sides)))
        size = np.array([(v[0] + 0.5 * v[15]) * 50, v[4], v[11]])
        return np.concatenate(parts + [0.12 * (size - size.mean()), 3 * v[1:3], [0.5 * v[15]], firm * v[6:9], firm * v[12:15], [0.1 * (v[5] + v[10])]])

    return least_squares(miss, start, x_scale=np.array([0.05] * 3 + [5.0] * 12 + [0.05]), diff_step=1e-3).x


def both(points):
    return np.concatenate([points, points * [-1, 1, 1]])


def tooth_marks(jaw, sign):
    his = np.array([(tip(cloud(f'left {jaw} {n} tooth'), sign) + tip(cloud(f'right {jaw} {n} tooth'), sign) * [-1, 1, 1]) / 2 for n in TEETH])
    return both(his), both(face()[0][jaw])


@lru_cache
def head():
    """The skull is placed by the teeth, the eyes, the top of the neck and the scalp."""
    from scipy.spatial import ConvexHull

    from place import eyeball
    points = np.concatenate([cloud(n) for n in files() if n.endswith('bone') and any(w in n for w in ('frontal', 'parietal', 'occipital', 'temporal', 'zygomatic', 'nasal'))])
    outer = points[ConvexHull(points).vertices]
    # One point for each 9 mm, so that no part of the skull counts for more than another.
    outer = outer[np.unique(np.floor(outer / 9), axis=0, return_index=True)[1]]
    goal = np.where(outer[:, 2] > 1530, 4.5, np.where(outer[:, 1] < -150, 7.0, 8.0))
    goal[(np.abs(outer[:, 0]) > 50) & (outer[:, 2] < 1530) & (outer[:, 1] < -110)] = 6.0
    bridge = np.concatenate([cloud(f'{side} nasal bone')[::40] for side in ('left', 'right')])
    bridge = np.repeat(bridge, max(1, len(outer) // 6 // len(bridge)), 0)
    outer, goal = np.concatenate([outer, bridge]), np.concatenate([goal, np.full(len(bridge), 3.0)])
    centers = lambda p: np.array([(p[p[:, 0] * side > 0].min(0) + p[p[:, 0] * side > 0].max(0)) / 2 for side in (1, -1)])
    source = next(file for file, name, _ in source_parts() if name == 'eyeball')
    top = cloud('atlas').mean(0) * [0, 1, 1]
    arch = np.concatenate([cloud(f'{side} zygomatic bone') for side in ('left', 'right')])
    arch = arch[np.abs(arch[:, 0]) > np.quantile(np.abs(arch[:, 0]), 0.8)]
    arch = arch[np.unique(np.floor(arch / 5), axis=0, return_index=True)[1]]
    marks = [(*tooth_marks('upper', 1), 3.0), (centers(raw(source).reshape(-1, 3)), centers(eyeball().reshape(-1, 3)), 1.5), (top[None], face()[1]['head'][None] + [0, 0, 2], 1.2)]
    middle = points.mean(0) * [0, 1, 1]
    start = np.array([0.88, 0, 0, -105, 40, 0, 0, 0, 0, middle[2] - 40, 0, 42, 0, 0, 0, 0])
    return middle, fit_bend(middle, start, marks, outer, goal, loose=1.2, firm=0.9, hold=3.0, sides=arch)


def skull(points):
    middle, v = head()
    return bend(points, v, middle)


@lru_cache
def jaw_fit():
    """The jaw hangs from the skull at its hinge, and its teeth and chin meet the model's."""
    from scipy.spatial import ConvexHull
    points = cloud('mandible')
    middle = points.mean(0) * [0, 1, 1]
    hinge = points[(points[:, 2] > points[:, 2].max() - 8) & (points[:, 1] > middle[1] + 10)]
    line = points[np.abs(points[:, 0]) < 5]
    chin = line[line[:, 1].argmin()] * [0, 1, 1]
    low = line[line[:, 2].argmin()] * [0, 1, 1]
    marks = [(*tooth_marks('lower', -1), 6.0), (hinge[::9], skull(hinge[::9]), 6.0), (chin[None], np.array([[0, -175.5, 1403.0]]), 1.5), (low[None], np.array([[0, -169.0, 1398.0]]), 1.5)]
    outer = points[ConvexHull(points).vertices]
    outer = outer[np.unique(np.floor(outer / 6), axis=0, return_index=True)[1]]
    side = points[(np.abs(points[:, 0]) > np.interp(points[:, 1], [-170, -110], [22, 42])) & (points[:, 2] < middle[2] + 12)]
    side = side[np.unique(np.floor(side / 6), axis=0, return_index=True)[1]]
    start = head()[1].copy()
    start[3], start[9] = skull(middle[None])[0, 1:]
    return middle, fit_bend(middle, start, marks, outer, np.full(len(outer), 5.0), 0.2, sides=side, cheek=10.5)


def jaw(points):
    middle, v = jaw_fit()
    return bend(points, v, middle)


@lru_cache
def hips():
    joints, body = our_joints(), person('female')
    c, s = np.cos(TILT), np.sin(TILT)
    change = np.array([[1, 0, 0], [0, c, -s], [0, s, c]]) * PELVIS
    middle = lambda p: p * [0, 1, 1]
    return change, middle(joint(body, 'upperleg01.L head')) - change @ middle(joints['upperleg01.L head'])


def trunk(points, bent=True, name=None):
    """The change of proportions, with the pelvis of a woman."""
    import basin
    out = plain_trunk(points, bent)
    return out + basin.step(out, name)


def plain_trunk(points, bent=True):
    front, back, her_front, her_back, rise = outlines()
    x, y, z = points.T
    held = np.clip(z, 845, 1420)
    up = rise(held) + (z - held) * 0.87
    deep = (her_back(up) - her_front(up)) / (back(held) - front(np.minimum(held, 1380)))
    deep = np.clip(0.97 * deep, 0.68, 0.88)
    chest = np.stack([np.interp(z, *WIDTH.T) * x, her_back(up) + deep * (y - back(held)), up], 1)
    low, high = smooth(1065, 965, z)[:, None], smooth(1375, 1478, z)[:, None]
    out = low * use(hips(), points) + high * skull(points) + (1 - low - high) * chest
    out[:, 1] += np.interp(z, *neck()) if bent else 0
    return out


@lru_cache
def neck():
    """How far the spine has to move, at each height, to run through the joints of the model's neck."""
    from scipy.interpolate import PchipInterpolator
    z, y = spine()
    at = np.arange(1290, 1500, 10.0)
    now = plain_trunk(np.stack([0 * at, np.interp(at, z, y), at], 1), False)
    joints = face()[1]
    path = np.array([now[0, 1:], now[2, 1:], *(joints[n][1:] for n in ('neck', 'neck-1', 'head'))])
    return at, PchipInterpolator(path[:, 1], path[:, 0], extrapolate=False)(np.clip(now[:, 2], path[0, 1], path[-1, 1])) - now[:, 1]


@lru_cache
def spine():
    """The middle of the spine in the source, from the top down."""
    names = [n for n in files() if n.endswith('vertebra') and 'disk' not in n] + ['axis']
    middle = np.array([(lambda p: p[np.abs(p[:, 0]) < 14])(cloud(n)).mean(0) for n in names])
    front = np.array([(lambda p: p[np.abs(p[:, 0]) < 14][:, 1].min())(cloud(n)) for n in names])
    order = middle[:, 2].argsort()
    return middle[order, 2], ndi.gaussian_filter1d(front[order] + 14, 1)


def vertebra(points):
    z, y = spine()
    at = np.array([0, np.interp(points[:, 2].mean(), z, y), points[:, 2].mean()])
    path = lambda h: np.array([0, np.interp(at[2] + h, z, y), at[2] + h])
    along = path(14) - path(-14)
    size = np.linalg.norm(along)
    ahead = trunk(np.stack([at, path(14), path(-14), at + [14, 0, 0], at - [14, 0, 0], at + [0, 14, 0], at - [0, 14, 0]]))
    goal = ahead[1] - ahead[2]
    wide = np.sqrt(np.linalg.norm(ahead[3] - ahead[4]) * np.linalg.norm(ahead[5] - ahead[6])) / 28
    facing, u = turn(along, goal), along / size
    change = facing @ (wide * np.eye(3) + (np.linalg.norm(goal) / size - wide) * np.outer(u, u))
    return change, ahead[0] - change @ at


def toe_line(n, side, ankle, lengths):
    """Where the joints of a toe go. The line runs from the tip through the middle of the toe and on into the ball of the foot, where the toe bones begin."""
    joints = face()[1]
    toe = 'big_toe' if n == 1 else f'small_toe_{n - 1}'
    tip, bend_, gap = (joints[f'{toe}.{k}.{side}'] for k in ('tip', '02', '01'))
    tip = tip + 5 * (bend_ - tip) / np.linalg.norm(bend_ - tip)
    back = (ankle - gap) * [1, 1, 0]
    back = back / np.linalg.norm(back) + [0, 0, 0.04]
    line = np.array([tip, bend_, gap, gap + 60 * back])
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    reach = np.concatenate([[0], np.cumsum(0.9 * lengths[::-1])])[::-1]
    return np.stack([np.interp(reach, along, line[:, k]) for k in range(3)], 1)


SEATS = {}


def seat(word, foot):
    """Turns, slides and sizes a foot a little, all at once, so that every bone behind the toes lies inside it."""
    from scipy.optimize import least_squares
    from scipy.spatial.transform import Rotation
    if word not in SEATS:
        bones = [n for n in files() if n.startswith(word) and any(w in n for w in ('cuneiform', 'cuboid', 'talus', 'calcaneus', 'metatarsal'))] + [f'navicular bone of {word} foot']
        points = np.concatenate([cloud(n)[::max(1, len(cloud(n)) // 250)] for n in bones])
        start = use(foot, points)
        middle = start.mean(0)

        def moved(v, points):
            return (points - middle) @ Rotation.from_rotvec(v[:3] / 50).as_matrix().T * (1 + v[6] / 50) + middle + v[3:6]

        def miss(v):
            d = under(moved(v, start))[0]
            return np.concatenate([np.maximum(0, 2.5 - d) / np.sqrt(len(d)) * 10, 0.12 * v])

        v = least_squares(miss, np.zeros(7), diff_step=1e-2, x_scale=2.0).x
        corners = moved(v, use(foot, np.concatenate([np.eye(3), np.zeros((1, 3))])))
        SEATS[word] = (corners[:3] - corners[3]).T, corners[3]
    return SEATS[word]


@lru_cache
def ball(word):
    """Where the top of the thigh bone goes, so that its ball lies in her socket."""
    import basin
    points = cloud(f'{word} femur')
    sign = 1 if word == 'left' else -1
    his_joint = our_joints()[f"upperleg01.{'L' if sign > 0 else 'R'} head"]
    middle, size = his_joint + [9 * sign, 0, 0], 23.0
    for _ in range(20):
        near = points[(np.abs(np.linalg.norm(points - middle, axis=1) - size) < 2.5) & (points[:, 0] * sign < middle[0] * sign + 5)]
        found = np.linalg.lstsq(np.c_[2 * near, np.ones(len(near))], (near ** 2).sum(1), rcond=None)[0]
        middle, size = found[:3], np.sqrt(found[3] + found[:3] @ found[:3])
    # The deepest part of the socket is a hollow that the ball does not touch, so it sits a little further out than the middle.
    return (basin.SEAT + [basin.GAP + 5.0, -4.0, -5.5]) * [sign, 1, 1] - LEG * (middle - his_joint)


@lru_cache(None)
def with_trunk(name):
    """The turn, size and move that come closest to what the trunk does to a bone. They are the same for every nudge."""
    return together(cloud(name), trunk(cloud(name)))[2]


@lru_cache(None)
def placed_vertebra(name):
    return vertebra(cloud(name))


def fitted(nudge):
    """A turn, size and move for each bone that is not simply part of the trunk. The nudges slide her joints sideways inside the flesh."""
    ours, body = our_joints(), person('female')
    out = {}
    for name in files():
        if (name.endswith('vertebra') or name == 'axis') and 'disk' not in name or 'intervertebral disk' in name:
            out[name] = placed_vertebra(name)
    for name in ('thyroid cartilage', 'hyoid bone'):
        change, to = with_trunk(name)
        for _ in range(12):
            d, inward = under(use((change, to), cloud(name)))
            to = to + 0.5 * max(0, 3 - d.min()) * inward[d.argmin()] * [0, 1, 1]
        out[name] = change, to
    for side, word in (('L', 'left'), ('R', 'right')):
        his = lambda n: ours[f'{n}.{side} head']
        hers = lambda n, end='head': joint(body, f'{n}.{side} {end}') + nudge.get(f'{n}.{side} {end}', 0)
        inner = lambda tip, before, gap: tip + gap * (before - tip) / np.linalg.norm(before - tip)

        out[f'{word} scapula'] = with_trunk(f'{word} scapula')
        a, b = ends(cloud(f'{word} clavicle'), np.array([0, -120, 1340]))
        to_a, to_b = trunk(a[None])[0], trunk(b[None])[0]
        for _ in range(12):
            out[f'{word} clavicle'] = between(a, b, to_a, to_b, 0.82)
            points = use(out[f'{word} clavicle'], cloud(f'{word} clavicle')[::10])
            d, inward = under(points)
            to_a = to_a + (np.maximum(0, 3.5 - d)[:, None] * inward)[np.maximum(0, 3.5 - d).argmax()] * 0.4
        shoulder = use(out[f'{word} scapula'], his('upperarm01')[None])[0]
        upper = out[f'{word} humerus'] = between(his('upperarm01'), his('lowerarm01'), shoulder, hers('lowerarm01'), ARM)
        facing = turn(his('lowerarm01') - his('upperarm01'), hers('lowerarm01') - shoulder)
        elbow = turn(facing @ (his('wrist') - his('lowerarm01')), hers('wrist') - hers('lowerarm01')) @ facing

        knuckles = ['wrist'] + [f'finger{n}-1' for n in (2, 3, 4, 5)]
        palm, size, hand = together(np.array([his(n) for n in knuckles]), np.array([hers(n) for n in knuckles]))
        hand = size * palm, hers('wrist') - size * palm @ his('wrist')
        for bone in CARPALS:
            out[f'{word} {bone}'] = hand
        for bone, guide in (('radius', palm), ('ulna', elbow)):
            a, b = ends(cloud(f'{word} {bone}'), his('lowerarm01'))
            to_a = hers('lowerarm01') + ARM * elbow @ (a - his('lowerarm01'))
            to_b = hers('wrist') + size * palm @ (b - his('wrist'))
            out[f'{word} {bone}'] = between(a, b, to_a, to_b, ARM, guide)

        def chain(names, stops, goals, thick, guide):
            for name, a, b, to_a, to_b in zip(names, stops, stops[1:], goals, goals[1:]):
                out[name] = between(a, b, to_a, to_b, thick, guide)
                guide = turn(guide @ (b - a), to_b - to_a) @ guide

        tail = lambda n: ours[f'{n}.{side} tail']
        for count, finger, n in FINGERS:
            root = ends(cloud(f'{word} {count} metacarpal bone'), his('wrist'))[0]
            chain([f'{word} {count} metacarpal bone'] + [f'{p} phalanx of {word} {finger}' for p in ('proximal', 'middle', 'distal')],
                  [root, his(f'finger{n}-1'), his(f'finger{n}-2'), his(f'finger{n}-3'), tail(f'finger{n}-3')],
                  [use(hand, root[None])[0], hers(f'finger{n}-1'), hers(f'finger{n}-2'), hers(f'finger{n}-3'), inner(hers(f'finger{n}-3', 'tail'), hers(f'finger{n}-3'), 3)], ARM, palm)
        root = his('finger1-1')
        chain([f'{word} first metacarpal bone', f'proximal phalanx of {word} thumb', f'distal phalanx of {word} thumb'],
              [root, his('finger1-2'), his('finger1-3'), tail('finger1-3')],
              [use(hand, root[None])[0], hers('finger1-2'), hers('finger1-3'), inner(hers('finger1-3', 'tail'), hers('finger1-3'), 3)], ARM, palm)

        hip = ball(word)
        rays = {}
        for count, toe, n in TOES:
            names = [f'{word} {count} metatarsal bone'] + [name for p in ('proximal', 'middle', 'distal') if (name := f'{p} phalanx of {word} {toe}') in files()]
            split = [ends(cloud(b), his('foot')) for b in names]
            stops = [split[0][0]] + [(p[1] + q[0]) / 2 for p, q in zip(split, split[1:])] + [split[-1][1]]
            rays[n] = names, stops, toe_line(n, side, hers('foot'), np.linalg.norm(np.diff(stops[1:], axis=0), axis=1))
        sole, size, foot = together(np.array([his('foot')] + [rays[n][1][1] for n in rays]), np.array([hers('foot')] + [rays[n][2][0] for n in rays]))
        foot = seat(word, foot)
        sole = foot[0] / np.cbrt(np.linalg.det(foot[0]))
        yaw = np.arctan2(sole[1, 0], sole[0, 0])
        out[f'{word} femur'] = between(his('upperleg01'), his('lowerleg01'), hip, hers('lowerleg01'), LEG)
        c, s = np.cos(yaw / 2), np.sin(yaw / 2)
        out[f'{word} patella'] = out[f'{word} femur']
        ankle = use(foot, his('foot')[None])[0]
        guide = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
        a, b = ends(cloud(f'{word} fibula'), his('lowerleg01'))
        closer = np.array([4.0 if side == 'L' else -4.0, 0, 0])

        def tucked(name, place, to):
            # The ankle end moves in until it is covered.
            low = cloud(f'{word} {name}')
            low = low[low[:, 2] < low[:, 2].min() + 60][::8]
            for _ in range(8):
                d, inward = under(use(place(to), low))
                to = to + 0.6 * max(0, 2 - d.min()) * inward[d.argmin()] * [1, 1, 0]
            return place(to)

        shin = tucked('tibia', lambda to: between(his('lowerleg01'), his('foot'), hers('lowerleg01'), to, SHIN, guide), ankle)
        out[f'{word} tibia'] = shin
        out[f'{word} fibula'] = tucked('fibula', lambda to: between(a, b, use(shin, a[None])[0], to, SHIN * 0.92, guide), use(shin, b[None])[0] - closer)
        for name in files():
            if name.endswith(f'of {word} foot') or name.startswith(word) and name.split()[-1] in ('talus', 'calcaneus') or name.startswith(word) and ('cuneiform' in name or 'cuboid' in name):
                out[name] = foot
        for names, stops, goals in rays.values():
            goals = [use(foot, stops[0][None])[0], *goals]
            thick = {}
            for _ in range(10):
                chain(names, stops, goals, LEG, sole)
                for k, name in enumerate(names[1:], 1):
                    out[name] = between(stops[k], stops[k + 1], goals[k], goals[k + 1], thick.get(name, LEG), sole)
                    d, inward = under(use(out[name], cloud(name)[::6]))
                    short = np.maximum(0, 1.5 - d)
                    if short.max() > 0:
                        push = 0.5 * (short[:, None] ** 2 * inward).sum(0) / short.sum()
                        goals[k], goals[k + 1] = goals[k] + push, goals[k + 1] + push
                        thick[name] = max(0.7, thick.get(name, LEG) - 0.02)
        out[f'sesamoid bone of {word} foot'] = out[f'{word} first metatarsal bone']
    return out


@lru_cache
def moves():
    """Slides the joints until the bones around them lie under the skin on every side."""
    body, nudge = person('female'), {}
    names = [f'{n}.{s} {e}' for s in 'LR' for n, e in [('lowerarm01', 'head'), ('wrist', 'head'), ('lowerleg01', 'head'), ('foot', 'head')]
             + [(f'finger{n}-{k}', 'head') for n in range(1, 6) for k in (1, 2, 3) if (n, k) != (1, 1)] + [(f'finger{n}-3', 'tail') for n in range(1, 6)]]
    spots = np.array([joint(body, n) for n in names])
    limbs = [n for n in files() if any(w in n for w in ('femur', 'tibia', 'fibula', 'humerus', 'radius', 'ulna', 'finger', 'thumb', 'metacarpal', 'talus', 'calcaneus', 'patella', *CARPALS))]
    for _ in range(40):
        now = fitted(nudge)
        points = np.concatenate([use(now[n], cloud(n)[::max(1, len(cloud(n)) // 500)]) for n in limbs])
        d, inward = under(points)
        fingers = spots + np.array([nudge.get(n, np.zeros(3)) for n in names])
        gap = np.linalg.norm(points[:, None] - fingers[None], axis=2)
        near = gap.argmin(1)
        short = np.maximum(0, 3.5 - d)
        for i, name in enumerate(names):
            mine = (near == i) & (short > 0)
            if mine.any():
                push = (short[mine, None] * inward[mine]) * short[mine, None]
                nudge[name] = np.clip(nudge.get(name, 0) + 0.5 * push.sum(0) / short[mine].sum(), -16, 16)
    return fitted(nudge)


def place_bone(name, points):
    kind = next(k for file, n, k in source_parts() if n == name)
    if kind in ('skull', 'teeth', 'gums', 'nose') and name != 'hyoid bone':
        return (jaw if name == 'mandible' or 'lower' in name else skull)(points)
    move = moves().get(name)
    return trunk(points, name=name) if move is None else use(move, points)


def shape(name):
    """The triangles of a placed bone. Those of the pelvis are the woman's own."""
    import basin
    return basin.bone(name) if name in basin.BONES else place_bone(name, cloud(name)).reshape(-1, 3, 3)
