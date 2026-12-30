import json
from functools import lru_cache
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2] / '.cache'
LIBRARY = ROOT / 'MakeHuman'
FLOOR = -14.0
FORWARD = 12.0
PEOPLE = {
    'male': dict(height=1727, tall=0.5, muscle=0.62, weight=0.70, race=dict(caucasian=0.78, asian=0.08, african=0.14), cup=None, firm=None, ideal=0.55, reach=0.55),
    'female': dict(height=1600, tall=0.5, muscle=0.48, weight=0.80, race=dict(caucasian=0.80, asian=0.10, african=0.10), cup=0.55, firm=0.70, ideal=0.25, reach=1.0),
}
DETAILS = {
    'male': {'eyes/*eye-scale-incr': 0.45, 'nose/nose-hump-incr': 0.35, 'nose/nose-scale-vert-incr': 0.2, 'nose/nose-width2-incr': 0.2,
             'mouth/mouth-lowerlip-volume-incr': 0.3, 'mouth/mouth-upperlip-volume-incr': 0.3, 'chin/chin-prominent-incr': 0.2, 'head/head-oval': 0.4},
    'female': {'eyes/*eye-scale-incr': 0.75, 'nose/nose-hump-incr': 0.15, 'nose/nose-width3-decr': 0.35, 'nose/nose-point-width-decr': 0.2,
               'mouth/mouth-lowerlip-volume-incr': 0.4, 'mouth/mouth-upperlip-volume-incr': 0.4, 'chin/chin-width-decr': 0.4,
               'chin/chin-triangle': 0.4, 'head/head-fat-decr': 0.35, 'head/head-scale-horiz-decr': 0.25, 'head/head-oval': 0.8, 'mouth/mouth-scale-horiz-incr': 0.15,
               'torso/torso-scale-depth-incr': 0.5, 'torso/torso-scale-horiz-incr': 0.4, 'stomach/stomach-tone-decr': 0.4},
}


@lru_cache
def base():
    points, uv, quads, maps, group, groups = [], [], [], [], None, []
    for line in (LIBRARY / '3dobjs/base.obj').read_text().splitlines():
        word = line.split()
        if not word:
            continue
        if word[0] == 'v':
            points.append([float(v) for v in word[1:4]])
        elif word[0] == 'vt':
            uv.append([float(v) for v in word[1:3]])
        elif word[0] == 'g':
            group = word[1]
        elif word[0] == 'f':
            corner = [[int(v) for v in w.split('/')[:2]] for w in word[1:5]]
            corner = corner + corner[-1:] * (4 - len(corner))
            quads.append([c[0] - 1 for c in corner])
            maps.append([c[1] - 1 for c in corner])
            groups.append(group)
    return np.array(points), np.array(uv), np.array(quads), np.array(maps), np.array(groups)


@lru_cache(None)
def target(name):
    file = LIBRARY / f'targets/{name}.target'
    rows = [line.split() for line in file.read_text().splitlines() if line and line[0].isdigit()]
    return np.array([int(r[0]) for r in rows], int), np.array([[float(v) for v in r[1:4]] for r in rows]).reshape(-1, 3)


def level(low, middle, high, value):
    return {low: max(0, 1 - 2 * value), middle: 1 - abs(2 * value - 1), high: max(0, 2 * value - 1)}


def shape(sex, tall=None, **changes):
    who = PEOPLE[sex] | changes
    tall = who['tall'] if tall is None else tall
    points = base()[0].copy()

    def add(name, weight):
        if weight > 1e-6:
            index, move = target(name)
            np.add.at(points, index, weight * move)

    for race, share in who['race'].items():
        add(f'macrodetails/{race}-{sex}-young', share)
    for muscle, a in level('minmuscle', 'averagemuscle', 'maxmuscle', who['muscle']).items():
        for weight, b in level('minweight', 'averageweight', 'maxweight', who['weight']).items():
            build = f'{sex}-young-{muscle}-{weight}'
            add(f'macrodetails/universal-{build}', a * b)
            add(f'macrodetails/proportions/{build}-idealproportions', a * b * who['ideal'])
            for height, c in level('minheight', '', 'maxheight', tall).items():
                if height:
                    add(f'macrodetails/height/{build}-{height}', a * b * c)
            if who['cup'] is not None:
                for cup, c in level('mincup', 'averagecup', 'maxcup', who['cup']).items():
                    for firm, d in level('minfirmness', 'averagefirmness', 'maxfirmness', who['firm']).items():
                        if (cup, firm) != ('averagecup', 'averagefirmness'):
                            add(f'breast/{build}-{cup}-{firm}', a * b * c * d)
    for name, weight in DETAILS[sex].items():
        for side in (('l-', 'r-') if name.split('/')[1].startswith('*') else ('',)):
            add(name.replace('*', side), weight)
    return np.stack([points[:, 0], -points[:, 2], points[:, 1]], 1) * 100


@lru_cache
def skeleton():
    data = json.loads((LIBRARY / 'rigs/default.mhskel').read_text())
    weights = json.loads((LIBRARY / 'rigs/default_weights.mhw').read_text())['weights']
    names = list(data['bones'])
    order = []
    while len(order) < len(names):
        order += [n for n in names if n not in order and (data['bones'][n]['parent'] in order or not data['bones'][n]['parent'])]
    table = np.zeros((len(base()[0]), len(order)))
    for name, pairs in weights.items():
        if name in order and pairs:
            index, value = np.array(pairs).T
            table[index.astype(int), order.index(name)] = value
    table[:, 0] += table.sum(1) == 0
    return data, order, table / table.sum(1, keepdims=True)


def joint(points, name):
    data = skeleton()[0]
    bone, end = name.rsplit(' ', 1)
    return points[data['joints'][data['bones'][bone][end]]].mean(0)


def turn(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v, c = np.cross(a, b), a @ b
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def spin(axis, angle):
    x, y, z = axis / np.linalg.norm(axis)
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(angle) * k + (1 - np.cos(angle)) * k @ k


def pose(points, aims, palms):
    data, order, weights = skeleton()
    turns, heads, new_heads = {}, {}, {}
    twist = {}
    for name in order:
        parent = data['bones'][name]['parent']
        head, tail = joint(points, f'{name} head'), joint(points, f'{name} tail')
        heads[name] = head
        if not parent:
            turns[name], new_heads[name] = np.eye(3), head
            continue
        new_heads[name] = new_heads[parent] + turns[parent] @ (head - heads[parent])
        rotation = turns[parent]
        side = name[-1]
        if name in aims:
            start, stop = aims[name]
            along = joint(points, f'{stop[0]}.{side} {stop[1]}') - head
            rotation = turn(rotation @ along, aims[name][0]) @ rotation
        if name.startswith('lowerarm01') and side in palms:
            forward = joint(points, f'finger3-1.{side} head') - joint(points, f'wrist.{side} head')
            across = joint(points, f'finger2-1.{side} head') - joint(points, f'finger5-1.{side} head')
            goal_forward, goal_across = palms[side]
            swing = turn(rotation @ forward, goal_forward)
            flat = lambda v: v - (v @ goal_forward) / (goal_forward @ goal_forward) * goal_forward
            p, q = flat(swing @ rotation @ across), flat(goal_across)
            axis = goal_forward / np.linalg.norm(goal_forward)
            twist[side] = np.arctan2(np.cross(p, q) @ axis, p @ q)
            rotation = spin(aims[name][0], 0.3 * twist[side]) @ rotation
        elif name.startswith('lowerarm02') and side in palms:
            rotation = spin(aims[f'lowerarm01.{side}'][0], 0.45 * twist[side]) @ rotation
        elif name.startswith('wrist') and side in palms:
            forward = joint(points, f'finger3-1.{side} head') - head
            rotation = turn(rotation @ forward, palms[side][0]) @ rotation
            across = rotation @ (joint(points, f'finger2-1.{side} head') - joint(points, f'finger5-1.{side} head'))
            axis = palms[side][0] / np.linalg.norm(palms[side][0])
            flat = lambda v: v - (v @ axis) * axis
            p, q = flat(across), flat(palms[side][1])
            rotation = spin(axis, np.arctan2(np.cross(p, q) @ axis, p @ q)) @ rotation
        turns[name] = rotation
    out = np.zeros_like(points)
    for i, name in enumerate(order):
        w = weights[:, i]
        on = w > 0
        out[on] += w[on, None] * ((points[on] - heads[name]) @ turns[name].T + new_heads[name])
    return out


@lru_cache
def our_joints():
    from parts import raw, source_parts
    files = {name: file for file, name, _ in source_parts()}
    cloud = lambda name: raw(files[name]).reshape(-1, 3)

    def ends(points, away=None):
        axis = np.linalg.svd(points[::7] - points[::7].mean(0), full_matrices=False)[2][0]
        t = points @ axis
        a, b = points[t < np.quantile(t, 0.08)].mean(0), points[t > np.quantile(t, 0.92)].mean(0)
        return (a, b) if a[2] > b[2] else (b, a)

    found = {}
    for side, word in (('L', 'left'), ('R', 'right')):
        humerus = cloud(f'{word} humerus')
        found[f'upperarm01.{side} head'] = humerus[humerus[:, 2] > humerus[:, 2].max() - 38].mean(0)
        found[f'lowerarm01.{side} head'] = humerus[humerus[:, 2] < humerus[:, 2].min() + 22].mean(0)
        found[f'wrist.{side} head'] = np.mean([cloud(f'{word} {b}').mean(0) for b in ('scaphoid', 'lunate', 'capitate')], 0)
        for n, metacarpal, finger in ((2, 'second', 'index'), (3, 'third', 'middle'), (4, 'fourth', 'ring'), (5, 'fifth', 'little')):
            hand = [ends(cloud(f'{word} {metacarpal} metacarpal bone'))] + [ends(cloud(f'{p} phalanx of {word} {finger} finger')) for p in ('proximal', 'middle', 'distal')]
            for k in range(3):
                found[f'finger{n}-{k + 1}.{side} head'] = (hand[k][1] + hand[k + 1][0]) / 2
            found[f'finger{n}-3.{side} tail'] = hand[3][1] + 4 * (hand[3][1] - hand[3][0]) / np.linalg.norm(hand[3][1] - hand[3][0])
        thumb = [ends(cloud(f'{word} first metacarpal bone'))] + [ends(cloud(f'{p} phalanx of {word} thumb')) for p in ('proximal', 'distal')]
        found[f'finger1-1.{side} head'] = thumb[0][0]
        found[f'finger1-2.{side} head'] = (thumb[0][1] + thumb[1][0]) / 2
        found[f'finger1-3.{side} head'] = (thumb[1][1] + thumb[2][0]) / 2
        found[f'finger1-3.{side} tail'] = thumb[2][1] + 4 * (thumb[2][1] - thumb[2][0]) / np.linalg.norm(thumb[2][1] - thumb[2][0])
        femur, tibia = cloud(f'{word} femur'), cloud(f'{word} tibia')
        head = femur[femur[:, 2] > femur[:, 2].max() - 40]
        found[f'upperleg01.{side} head'] = head[np.abs(head[:, 0]) < np.quantile(np.abs(head[:, 0]), 0.5)].mean(0)
        found[f'lowerleg01.{side} head'] = (femur[femur[:, 2] < femur[:, 2].min() + 20].mean(0) + tibia[tibia[:, 2] > tibia[:, 2].max() - 20].mean(0)) / 2
        found[f'foot.{side} head'] = cloud(f'{word} talus').mean(0)
        toes = [('big toe', 1, 'first'), ('second toe', 2, 'second'), ('third toe', 3, 'third'), ('fourth toe', 4, 'fourth'), ('little toe', 5, 'fifth')]
        front = lambda p: p[p[:, 1] < np.quantile(p[:, 1], 0.1)].mean(0)
        back = lambda p: p[p[:, 1] > np.quantile(p[:, 1], 0.9)].mean(0)
        for toe, n, metatarsal in toes:
            found[f'toe{n}-1.{side} head'] = (front(cloud(f'{word} {metatarsal} metatarsal bone')) + back(cloud(f'proximal phalanx of {word} {toe}'))) / 2
            tip = front(cloud(f'distal phalanx of {word} {toe}'))
            found[f'toe{n}-{2 if n == 1 else 3}.{side} tail'] = tip + [0, -4, 0]
        eyes = cloud('eyeball')
        found[f'eye.{side} head'] = eyes[eyes[:, 0] > 0 if side == 'L' else eyes[:, 0] < 0].mean(0)
    atlas = cloud('atlas')
    found['head head'] = atlas.mean(0) * [0, 1, 1] + [0, -8, 0]
    return found


def aims(reach=1.0):
    ours = our_joints()
    out, palms = {}, {}
    for side in 'LR':
        chain = lambda bone, start, stop: out.__setitem__(f'{bone}.{side}', ((ours[f'{stop[0]}.{side} {stop[1]}'] - ours[f'{start}.{side} head']) * ([reach, 1, 1] if 'arm' in bone else 1), stop))
        chain('upperarm01', 'upperarm01', ('lowerarm01', 'head'))
        chain('lowerarm01', 'lowerarm01', ('wrist', 'head'))
        chain('upperleg01', 'upperleg01', ('lowerleg01', 'head'))
        chain('lowerleg01', 'lowerleg01', ('foot', 'head'))
        for n in range(1, 6):
            for k in (1, 2):
                chain(f'finger{n}-{k}', f'finger{n}-{k}', (f'finger{n}-{k + 1}', 'head'))
            chain(f'finger{n}-3', f'finger{n}-3', (f'finger{n}-3', 'tail'))
        palms[side] = (ours[f'finger3-1.{side} head'] - ours[f'wrist.{side} head'], ours[f'finger2-1.{side} head'] - ours[f'finger5-1.{side} head'])
    return out, palms


def wrapped_file(sex):
    return ROOT / 'body' / sex / 'wrapped.npz'


@lru_cache
def person(sex, flat=False):
    """The body that everything else is fitted to. It takes the shape of the visible skin once panam.py or jason.py has wrapped it around that."""
    if wrapped_file(sex).exists():
        return np.load(wrapped_file(sex))['flat' if flat else 'points']
    return designed(sex, flat)


@lru_cache
def designed(sex, flat=False):
    form = shape(sex)
    if flat and sex == 'female':
        form = shape(sex, cup=0) + 0.45 * (shape(sex, cup=0) - shape(sex, cup=0.5))
    points = pose(form, *aims(PEOPLE[sex]['reach']))
    body = np.unique(base()[2][base()[4] == 'body'])
    low, high = points[body, 2].min(), points[body, 2].max()
    points = points * PEOPLE[sex]['height'] / (high - low)
    points[:, 2] += FLOOR - points[body, 2].min()
    hips = lambda get: (get('upperleg01.L head') + get('upperleg01.R head')) / 2
    ours = hips(lambda n: our_joints()[n])
    points[:, 1] += ours[1] - hips(lambda n: joint(points, n))[1] + FORWARD
    return points


def subdivide(points, quads):
    ring = np.stack([quads, np.roll(quads, -1, 1)], 2).reshape(-1, 2)
    edges, index = np.unique(np.sort(ring, 1), axis=0, return_inverse=True)
    index = index.reshape(-1, 4)
    faces = points[quads].mean(1)
    near = np.zeros((len(edges), points.shape[1]))
    count = np.bincount(index.ravel(), minlength=len(edges))
    for k in range(4):
        np.add.at(near, index[:, k], faces)
    middle = points[edges].mean(1)
    border = count != 2
    crease = np.where(border[:, None], middle, (middle + near / np.maximum(1, count)[:, None]) / 2)
    n = np.bincount(quads.ravel(), minlength=len(points))[:, None]
    face_sum, edge_sum = np.zeros_like(points), np.zeros_like(points)
    for k in range(4):
        np.add.at(face_sum, quads[:, k], faces)
    m = np.bincount(edges.ravel(), minlength=len(points))[:, None]
    for k in range(2):
        np.add.at(edge_sum, edges[:, k], middle)
    safe = np.maximum(1, n)
    moved = (face_sum / safe + 2 * edge_sum / np.maximum(1, m) + (safe - 3) * points) / safe
    edge_points = np.unique(edges[border])
    if len(edge_points):
        total, valence = np.zeros_like(points), np.zeros((len(points), 1))
        for k in range(2):
            np.add.at(total, edges[border, k], middle[border])
            np.add.at(valence, edges[border, k], 1)
        moved[edge_points] = (total / np.maximum(1, valence) + points)[edge_points] / 2
    moved = np.where(n > 0, moved, points)
    a, b = len(points), len(points) + len(edges)
    f = b + np.arange(len(quads))
    small = [np.stack([quads[:, k], a + index[:, k], f, a + index[:, k - 1]], 1) for k in range(4)]
    return np.concatenate([moved, crease, faces]), np.stack(small, 1).reshape(-1, 4)


def spread(values, quads):
    ring = np.stack([quads, np.roll(quads, -1, 1)], 2).reshape(-1, 2)
    edges, index = np.unique(np.sort(ring, 1), axis=0, return_inverse=True)
    index = index.reshape(-1, 4)
    a, b = len(values), len(values) + len(edges)
    f = b + np.arange(len(quads))
    small = [np.stack([quads[:, k], a + index[:, k], f, a + index[:, k - 1]], 1) for k in range(4)]
    return np.concatenate([values, values[edges].mean(1), values[quads].mean(1)]), np.stack(small, 1).reshape(-1, 4)


@lru_cache(None)
def picture(name):
    from PIL import Image
    return np.asarray(Image.open(LIBRARY / f'masks/mpfb_{name}.jpg').convert('L')) / 255


def smooth_mesh(points, group, rounds):
    _, uv, quads, maps, groups = base()
    at = groups == group
    quads, maps = quads[at], maps[at]
    for _ in range(rounds):
        points, quads = subdivide(points, quads)
        uv, maps = spread(uv, maps)
    used, faces = np.unique(quads, return_inverse=True)
    place = np.zeros((len(points), 2))
    place[quads.ravel()] = uv[maps.ravel()]
    return points[used], faces.reshape(-1, 4), place[used]


def sample(name, uv):
    from scipy import ndimage as ndi
    image = picture(name)
    return ndi.map_coordinates(image, [(1 - uv[:, 1]) * image.shape[0] - 0.5, uv[:, 0] * image.shape[1] - 0.5], order=1, mode='nearest')


def split(quads):
    faces = np.concatenate([quads[:, :3], quads[:, [0, 2, 3]]])
    return faces[(faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 2] != faces[:, 0])]


def volume(points, quads):
    t = np.concatenate([quads[:, :3], quads[:, [0, 2, 3]]])
    a, b, c = points[t].transpose(1, 0, 2)
    return np.einsum('ij,ij->i', a, np.cross(b, c)).sum() / 6e6


if __name__ == '__main__':
    quads = base()[2][base()[4] == 'body']
    for sex in PEOPLE:
        p = person(sex)
        print(sex, 'litres', round(volume(p, quads), 1), p[quads].min((0, 1)).round(), p[quads].max((0, 1)).round())
        for name, want in our_joints().items():
            if '.L' in name or '.' not in name:
                print(f'  {name:22s} {want.round()}  {joint(p, name).round()}')
