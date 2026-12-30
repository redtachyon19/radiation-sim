"""The man's skin: the Jason Duval model, read by jason_blend.py.

The model keeps its shape. It is scaled evenly, its arms are lowered and its legs brought in so that it fits the scanner. Its cap, clothes, long beard, body hair and tattoo are left out.

    python3 jason.py wrap    wraps the MakeHuman body around the model, so that the source's anatomy can be carried into it
    python3 jason.py save    writes the skin, eyes, hair and textures for the 3D view
"""
import json
import os
import sys

os.environ['SEX'] = 'male'

from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi
from scipy.interpolate import PchipInterpolator, RBFInterpolator
from scipy.spatial import cKDTree

import human
import outlet
import resting
import scrotum
from human import ROOT, split, wrapped_file
from mesh import ARM, around, arranged, cut, finer, matches, normals_of, picture, triangles, write

FILES = ROOT / 'Jason'
TALL = 1656
# His arms are thick, so they need more room beside the chest. The forearms hang down, which keeps the hands inside the scan.
ARM_ANGLE, ELBOW_ANGLE = 28, 6
LEG_TURN = 6.5
SKIN = ('Face', 'Torso', 'Legs', 'Toenails', 'EyeSocket', 'Arms', 'Fingernails', 'Jason')


def is_(model, *starts, key='body'):
    return np.isin(model[f'{key}_material'], [i for i, n in enumerate(model[f'{key}_materials'].tolist()) if n.startswith(starts)])


def lowered(model):
    """The body with the penis hanging, and the places of its bones."""
    names, heads, points = model['bones'].tolist(), model['heads'].astype(float), model['body_points'].astype(float)
    line, share = resting.straight(model), resting.shares(model)
    shapes = [model[f'foreskin_{n}'] for n in resting.FORESKIN]
    hooded = resting.hood(points, resting.own_quads(model), share, shapes[-1])
    out, bones = resting.rest(points, line, share, resting.around(line, points, share), shapes, hooded, resting.chosen())
    heads[[names.index(f'shaft{k}') for k in range(1, 8)]] = bones[:-1]
    return out, heads, bones[-1]


@lru_cache
def load():
    model = dict(np.load(FILES / 'jason.npz'))
    before = model['body_points'].astype(float)
    model['body_points'], model['heads'], tip = lowered(model)
    model['bones'], model['heads'] = np.append(model['bones'], 'tip'), np.concatenate([model['heads'], [tip]])
    skin = head_skin(model)
    model['hair_points'] = model['hair_flat'] = lifted(model, skin)
    grown(model, skin)
    # The copies bend with the head as well.
    model['hair_points'] = lifted(model, skin)
    model['hair_points'] = styled(model, skin)
    # The curls keep to the skin that they grow from.
    near = cKDTree(before).query(model['curls_points'].reshape(-1, 8, 3)[:, :2].mean(1), k=1)[1]
    model['curls_points'], stay = resting.curls(model['curls_points'], (model['body_points'] - before)[near], resting.straight(np.load(FILES / 'jason.npz'))[0, 2], resting.looks())
    whole = stay[model['curls_quads'][:, 0] // 8]
    for part in ('quads', 'maps', 'material'):
        model[f'curls_{part}'] = model[f'curls_{part}'][whole]
    return model


# Where the hair turns on the back of the head. It grows away from here.
CROWN = np.array([8.0, 62, 1862])


def head_skin(model):
    """Points all over the head with the way out from each, and how much of the skin each stands for."""
    points, faces, _, _ = finer(model, model['body_points'], 'body', is_(model, 'Face', 'Torso'), 2)
    normals = normals_of(points, faces)
    middle, out = points[faces].mean(1), normals[faces].mean(1)
    size = np.linalg.norm(np.cross(points[faces[:, 2]] - points[faces[:, 0]], points[faces[:, 3]] - points[faces[:, 1]]), axis=1) / 2
    head = middle[:, 2] > 1640
    middle, out, size = middle[head], out[head], size[head]
    out /= np.maximum(np.linalg.norm(out, axis=1), 1e-9)[:, None]
    # The way out is away from the middle of the skull.
    if np.einsum('ij,ij->i', middle - [0, 0, 1770], out).mean() < 0:
        out = -out
    return middle, out, size


def hairy(points):
    """Where hair grows on the crown and the back of the head. The cap left most of it bare."""
    x, y, z = np.abs(points[:, 0]), points[:, 1], points[:, 2]
    ear = (x > 68) & (y < 22) & (z < 1782)
    return ((z > 1832) & (y > -72) | (y > 0) & (z > 1700 + 0.45 * np.clip(60 - y, 0, 60))) & ~ear


def lifted(model, skin):
    """The hair was pressed flat to fit under the cap, in places into the skull. This lifts it out again, in the order that it lay."""
    fine, normals, _ = skin
    hair = model['hair_points'].astype(float)
    far, near = cKDTree(fine).query(hair, k=6)
    weight = 1 / (far + 0.5) ** 2
    weight /= weight.sum(1)[:, None]
    normal = (normals[near] * weight[..., None]).sum(1)
    normal /= np.linalg.norm(normal, axis=1)[:, None]
    depth = (((hair[:, None] - fine[near]) * normals[near]).sum(2) * weight).sum(1)
    want = np.where(depth < 7, 1.2 + 5.8 * np.exp((np.minimum(depth, 7) - 7) / 5.8), depth)
    return hair + (want - depth)[:, None] * normal


def grown(model, skin):
    """Closes the bare places under the cap with copies of the model's own locks, each turned to lie along the head."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    fine, normals, size = skin
    points, quads = model['hair_points'], model['hair_quads']
    edges = np.concatenate([quads[:, [0, 1]], quads[:, [1, 2]]])
    count, lock = connected_components(coo_matrix((np.ones(len(edges)), edges.T), (len(points), len(points))), directed=False)
    number = np.bincount(lock, minlength=count)
    middle = np.stack([np.bincount(lock, points[:, k], count) for k in range(3)], 1) / number[:, None]
    tree = cKDTree(fine)

    def frame(at, along):
        out = normals[tree.query(at)[1]]
        along = along - (along * out).sum(1)[:, None] * out
        along /= np.maximum(np.linalg.norm(along, axis=1), 1e-9)[:, None]
        return np.stack([along, np.cross(out, along), out], 2)
    order = np.argsort(lock, kind='stable')
    starts = np.append(0, np.cumsum(number))
    spread = np.zeros((count, 3))
    for c in range(count):
        mine = points[order[starts[c]:starts[c + 1]]]
        far = mine[np.linalg.norm(mine - middle[c], axis=1).argmax()]
        spread[c] = far - middle[c]
    spread *= np.where((spread * (middle - CROWN)).sum(1) < 0, -1, 1)[:, None]
    # As many locks everywhere as in the well covered places.
    near = np.array([len(n) for n in cKDTree(middle).query_ball_point(fine, 9)])
    # The front of the hair needs twice as many, because it is seen from its roots.
    front = (fine[:, 1] < -35) & (fine[:, 2] > 1790)
    bare = hairy(fine) | front & (cKDTree(points).query(fine)[0] < 6)
    full = np.quantile(near[(near > 3) & (fine[:, 2] > 1760)], 0.6)
    lack = np.clip(1 + front - near / full, 0, 2) * bare * size
    random = np.random.default_rng(5)
    wanted = int(1.25 * full * lack.sum() / (np.pi * 81))
    to = random.choice(len(fine), wanted, p=lack / lack.sum())
    donors = np.flatnonzero((middle[:, 2] > 1745) & (number == 8) & (np.linalg.norm(spread, axis=1) < 24))
    chosen = random.choice(donors, wanted)
    goal = fine[to] + random.normal(0, 1.2, (wanted, 3))
    goal = fine[tree.query(goal)[1]]
    turn_ = np.radians(random.normal(0, 13, wanted))
    old, new = frame(middle[chosen], spread[chosen]), frame(goal, goal - CROWN + 1e-3)
    c, s = np.cos(turn_), np.sin(turn_)
    twist = np.zeros((wanted, 3, 3))
    twist[:, 0, 0], twist[:, 0, 1], twist[:, 1, 0], twist[:, 1, 1], twist[:, 2, 2] = c, -s, s, c, 1
    spin = new @ twist @ old.transpose(0, 2, 1)
    index = order[starts[chosen][:, None] + np.arange(8)]
    from_skin = fine[tree.query(middle[chosen])[1]]
    height = ((middle[chosen] - from_skin) * old[:, :, 2]).sum(1).clip(1.5, 6)
    moved = np.einsum('nij,nkj->nki', spin, points[index] - middle[chosen][:, None]) + (goal + height[:, None] * new[:, :, 2])[:, None]
    # The faces of each copied lock.
    first = np.argsort(lock[quads[:, 0]], kind='stable')
    many = np.bincount(lock[quads[:, 0]], minlength=count)
    at = np.append(0, np.cumsum(many))
    place = np.full(len(points), -1)
    place[order] = np.arange(len(points)) - np.repeat(starts[:-1], number)
    rows = np.concatenate([first[at[k]:at[k + 1]] for k in chosen])
    copy = np.repeat(np.arange(wanted), many[chosen])
    print('hair: added', wanted, 'locks to', count)
    model['hair_quads'] = np.concatenate([quads, len(points) + 8 * copy[:, None] + place[quads[rows]]])
    model['hair_maps'] = np.concatenate([model['hair_maps'], model['hair_maps'][rows]])
    model['hair_material'] = np.concatenate([model['hair_material'], model['hair_material'][rows]])
    model['hair_points'] = np.concatenate([points, moved.reshape(-1, 3)])


def styled(model, skin):
    """The model only has hair for under its cap. This makes the cut without it: longer and raised on top, swept up in front, short at the sides."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    fine, normals, _ = skin
    points, quads = model['hair_points'].astype(float), model['hair_quads']
    ramp = lambda x: (lambda t: t * t * (3 - 2 * t))(np.clip(x, 0, 1))
    edges = np.concatenate([quads[:, [0, 1]], quads[:, [1, 2]]])
    count, lock = connected_components(coo_matrix((np.ones(len(edges)), edges.T), (len(points), len(points))), directed=False)
    mean = lambda v: np.stack([np.bincount(lock, v[:, k], count) for k in range(3)], 1) / np.bincount(lock, minlength=count)[:, None]
    middle = mean(points)
    away = points - middle[lock]
    last = np.lexsort((np.linalg.norm(away, axis=1), lock))
    axis = away[last[np.append(np.diff(lock[last]) > 0, True)]]
    axis *= np.where((axis * (middle - CROWN)).sum(1) < 0, -1, 1)[:, None]
    axis /= np.maximum(np.linalg.norm(axis, axis=1), 1e-9)[:, None]
    # How far each point is from the root of its lock, from 0 to 1.
    along = (away * axis[lock]).sum(1)
    low, high = np.full(count, 1e9), np.full(count, -1e9)
    np.minimum.at(low, lock, along)
    np.maximum.at(high, lock, along)
    t = (along - low[lock]) / np.maximum(high - low, 1e-6)[lock]
    root = middle + axis * low[:, None]
    top = ramp((root[:, 2] - 1795) / 45)
    front = ramp((-35 - root[:, 1]) / 40) * ramp((root[:, 2] - 1785) / 25)
    longer = (high - low) * (0.75 * top * (1 - 0.8 * front))
    out = points + axis[lock] * (t * longer[lock])[:, None]
    # Locks gather in tufts, which point a little to the same place.
    random = np.random.default_rng(8)
    seeds = root[random.choice(count, 420, replace=False)]
    tuft = cKDTree(seeds).query(root)[1]
    tip = middle + axis * (high + longer)[:, None]
    size = np.maximum(np.bincount(tuft, minlength=len(seeds)), 1)
    meet = np.stack([np.bincount(tuft, tip[:, k], len(seeds)) for k in range(3)], 1) / size[:, None]
    out += (0.4 * top[lock] * t ** 1.5)[:, None] * (meet[tuft] - tip)[lock]
    tall = (3 + 15 * top + 2 * front) * random.uniform(0.05, 1.0, count) ** (0.7 + 0.5 * front) * random.uniform(0.75, 1.15, len(seeds))[tuft]
    far, near = cKDTree(fine).query(out, k=12)
    weight = 1 / (far + 4) ** 2
    weight /= weight.sum(1)[:, None]
    normal = (normals[near] * weight[..., None]).sum(1)
    normal /= np.linalg.norm(normal, axis=1)[:, None]
    depth = (((out[:, None] - fine[near]) * normals[near]).sum(2) * weight).sum(1)
    up = normal + 0.5 * front[lock, None] * np.array([0, -0.15, 1])
    up /= np.linalg.norm(up, axis=1)[:, None]
    lift = tall[lock] * t ** 0.8
    return out + (np.clip(depth, 1.2, 5) - depth)[:, None] * normal + lift[:, None] * up


def apart(model, points):
    """Where the inside of an arm sinks into the side of the chest, both are pressed flat halfway. That is out of sight, between the two."""
    from scipy.interpolate import LinearNDInterpolator
    index, group, weight = model['weights'].T
    on = np.isin(group.astype(int), [i for i, n in enumerate(model['groups'].tolist()) if n.startswith(ARM)])
    arm = np.bincount(index[on].astype(int), weight[on], len(points)) / np.maximum(np.bincount(index.astype(int), weight, len(points)), 1e-9)
    rows = is_(model, 'Torso', 'Arms')
    normals = normals_of(points, model['body_quads'][rows])
    used = np.zeros(len(points), bool)
    used[np.unique(model['body_quads'][rows])] = True
    height = (points[:, 2] > 1050) & (points[:, 2] < 1330) & used
    if np.einsum('ij,ij->i', points[height & (arm < 0.1)] * [1, 0, 0], normals[height & (arm < 0.1)]).mean() < 0:
        normals = -normals
    deepest = 0
    for sign in (1, -1):
        x, out = sign * points[:, 0], sign * normals[:, 0]
        chest = np.flatnonzero(height & (arm < 0.5) & (out > 0.15) & (x > 60))
        inner = np.flatnonzero(height & (arm >= 0.5) & (out < -0.15) & (x > 60))
        side, facing = (LinearNDInterpolator(points[k][:, 1:], x[k]) for k in (chest, inner))
        change = {}
        for mine, way in ((chest, -1), (inner, 1)):
            a, b = side(points[mine][:, 1:]), facing(points[mine][:, 1:])
            deep = np.nan_to_num(a - b + 3, nan=0).clip(0)
            deepest = max(deepest, deep.max())
            change[way] = mine, x[mine] + way * deep / 2
        for mine, value in change.values():
            points[mine, 0] = sign * value
    print('arms: pressed at most', round(deepest / 2, 1), 'mm')


@lru_cache
def placed():
    model = load()
    parts, bones = arranged(model, 'male', ('hair', 'lashes', 'curls'), TALL, ARM_ANGLE, LEG_TURN, ELBOW_ANGLE)
    apart(model, parts['body'])
    parts['body'] = outlet.opened(model['body_quads'][is_(model, 'Torso', 'Jason')], parts['body'])
    return parts, bones


@lru_cache
def outer_skin():
    """The closed skin with its penis and scrotum, as triangles, with the points that belong to them."""
    model = load()
    keep = is_(model, 'Face', 'Torso', 'Legs', 'Arms', 'Jason', 'EyeSocket', 'Teeth', 'Fingernails', 'Toenails')
    points, quads, _, _ = finer(model, placed()[0]['body'], 'body', keep, 1)
    return points[split(quads)]


def wrap():
    model = load()
    parts, bones = placed()
    names = model['body_materials'].tolist()
    points, quads, _, kind = finer(model, parts['body'], 'body', is_(model, *SKIN), 1)
    facing = normals_of(points, quads)
    if np.einsum('ij,ij->i', points - points.mean(0), facing).mean() < 0:
        facing = -facing
    own = np.unique(quads[np.isin(kind, [names.index('Jason Penis')])])
    # The neutral body has no penis or scrotum to match, so only the skin around them counts.
    front = own[(points[own, 1] < bones['shaft1'][1] + 60) & (points[own, 2] < bones['shaft1'][2] + 32) & (np.abs(points[own, 0]) < 40)]
    outer = np.setdiff1d(np.unique(quads), np.concatenate([np.unique(quads[kind == names.index('EyeSocket-2.001')]), front]))
    ball = parts['body'][np.unique(model['body_quads'][is_(model, 'Sclera')])]
    wrapped, _, _, used, faces = around('male', points[outer], facing[outer], matches(bones), ball, TALL)
    wrapped_file('male').parent.mkdir(parents=True, exist_ok=True)
    np.savez(wrapped_file('male'), points=wrapped, flat=wrapped)
    print('shape', wrapped[used].min(0).round(), wrapped[used].max(0).round(), 'litres', round(human.volume(wrapped, faces), 1))


@lru_cache
def privates():
    """How far the source's penis, testes and ducts move to end up in the model's own."""
    from parts import named, raw
    from place import warp
    cloud = lambda name: np.concatenate([raw(f).reshape(-1, 3)[::3] for f in named(name)]).astype(float)
    bones = placed()[1]
    shaft, glans = cloud('corpus cavernosum of penis'), cloud('glans penis')
    both = np.concatenate([shaft, glans])
    root, tip = shaft[shaft[:, 1] > shaft[:, 1].max() - 10].mean(0) * [0, 1, 1], glans[glans[:, 2] < glans[:, 2].min() + 5].mean(0) * [0, 1, 1]
    way = (tip - root) / np.linalg.norm(tip - root)
    t = (both - root) @ way
    # Cuts across the source's penis, from the pubic bone to its tip, and where they belong in the model's.
    cuts = np.linspace(0.42, 0.99, 7) * t.max()
    near = [both[np.abs(t - s) < 4] for s in cuts]
    line = np.array([(n.min(0) + n.max(0)) / 2 * [0, 1, 1] for n in near])
    wide = np.array([np.ptp(n[:, 0]) / 2 for n in near])
    path = np.array([bones[k] for k in ('shaftRoot', 'shaft1', 'shaft2', 'shaft3', 'shaft4', 'shaft5', 'shaft6', 'shaft7', 'tip')])
    along = np.append(0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1)))
    goal = np.stack([np.interp(np.linspace(0.12, 0.95, 7) * along[-1], along, path[:, k]) for k in range(3)], 1)
    up = lambda d: np.array([0, -d[2], d[1]]) / np.linalg.norm(d)
    here, there = [], []
    for a, b, r, da, db in zip(line, goal, wide, np.gradient(line, axis=0), np.gradient(goal, axis=0)):
        for x, o in ((1, 0), (-1, 0), (0, 1), (0, -1), (0, 0)):
            here.append(a + r * (x * np.array([1, 0, 0]) + o * up(da)))
            there.append(b + min(r, 11.5) * (x * np.array([1, 0, 0]) + o * up(db)))
    corners = np.array(np.meshgrid([-1, 0, 1], [-1, 0, 1], [-1, 0, 1])).reshape(3, -1).T
    for word in ('left', 'right'):
        ball = cloud(f'{word} testis')
        here.extend(ball.mean(0) + corners * 14)
        there.extend(scrotum.hung(word, ball.mean(0) + corners * 14))
    # Whatever lies behind and above the pubic bone moves with the organs around it.
    ducts = np.concatenate([cloud(f'{word} deferent duct') for word in ('left', 'right')])
    still = np.concatenate([cloud('prostate')[::9], cloud('seminal vesicle')[::9], shaft[t[:len(shaft)] < 0.25 * t.max()][::5], ducts[ducts[:, 2] > 800][::5]])
    here, there = np.concatenate([here, still]), np.concatenate([there, warp('trunk')(still)])
    _, first = np.unique(here.round(1), axis=0, return_index=True)
    return RBFInterpolator(here[first], (there - here)[first], kernel='linear', smoothing=0.3)


# Pictures

def baked(places, values, size):
    """Draws values given at the corners of triangles into a picture, by the place of each corner in it."""
    out, done = np.zeros((size, size, values.shape[2]), np.float32), np.zeros((size, size), bool)
    at = np.stack([places[..., 0] * size, (1 - places[..., 1]) * size], -1) - 0.5
    for (a, b, c), v in zip(at, values):
        area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(area) < 1e-9:
            continue
        (x0, y0), (x1, y1) = np.maximum(0, np.floor(np.min([a, b, c], 0))).astype(int), np.minimum(size - 1, np.ceil(np.max([a, b, c], 0))).astype(int)
        x, y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        s = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area
        t = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area
        inside = (s >= -0.02) & (t >= -0.02) & (s + t <= 1.02)
        found = (v[0] + s[..., None] * (v[1] - v[0]) + t[..., None] * (v[2] - v[0]))[inside]
        out[y[inside], x[inside]], done[y[inside], x[inside]] = found, True
    near = ndi.distance_transform_edt(~done, return_distances=False, return_indices=True)
    return out[tuple(near)]


def read(name, size, mode='RGB'):
    return np.asarray(picture(FILES / 'textures' / name, size, mode)).astype(np.float32)


def look_up(image, uv):
    size = image.shape[0]
    at = [(1 - uv[..., 1] % 1) * size - 0.5, uv[..., 0] % 1 * size - 0.5]
    return np.stack([ndi.map_coordinates(image[..., k], at, order=1, mode='nearest') for k in range(image.shape[2])], -1)


def warmer(image):
    """The small change of red that the model's materials make."""
    linear = (image[..., 0] / 255) ** 2.2
    out = image.copy()
    out[..., 0] = 255 * PchipInterpolator([0, 0.5302, 1], [0, 0.5919, 1])(linear) ** (1 / 2.2)
    return out


def relief(*names, size, flips=()):
    """Adds up the slopes of several relief pictures. The pictures made for the game have their green turned around."""
    total = 0
    for name in names:
        n = read(name, size)[..., :2] / 127.5 - 1
        if name in flips:
            n[..., 1] *= -1
        total = total + n
    return total


def as_relief(slope):
    up = np.sqrt(np.clip(1 - (slope ** 2).sum(2), 0.05, 1))
    n = np.concatenate([slope, up[..., None]], 2)
    return (n / np.linalg.norm(n, axis=2, keepdims=True) + 1) * 127.5


def corners_of(model, key, rows, *values):
    quads, maps = model[f'{key}_quads'][rows], model[f'{key}_maps'][rows]
    faces, places = np.concatenate([quads[:, :3], quads[:, [0, 2, 3]]]), np.concatenate([maps[:, :3], maps[:, [0, 2, 3]]])
    return faces, places


def scalp(model, name, size):
    """How much short hair to paint on the skin: wherever the hair of the model grows, and between its strands."""
    faces, places = corners_of(model, 'body', is_(model, name))
    where = baked(model['body_uv'][places] % 1, model['body_points'][faces], size)
    # The copied locks hang over the forehead, so only the model's own say where hair grows.
    hair = model['hair_flat']
    flat = where.reshape(-1, 3)
    far = np.full(len(flat), 99.0, np.float32)
    up = flat[:, 2] > 1640
    far[up] = cKDTree(hair).query(flat[up], distance_upper_bound=60)[0].clip(0, 60)
    amount = np.clip((7 - far.reshape(size, size)) / 5, 0, 1)
    return ndi.gaussian_filter(np.maximum(amount, hairy(flat).reshape(size, size)), size / 200)


# The scars painted on the face, as lines in its picture of 4096 by 4096: a hook on the chin and a cut through the left eyebrow.
CHIN = ((2650, 3405), (2510, 3492), (2382, 3550), (2307, 3532), (2273, 3573), (2292, 3632), (2360, 3684), (2480, 3724))
BROW = ((2640, 1945), (2840, 2035))


def healed(image, line, wide, other):
    """Fills a scar with skin from another place of the same picture, matched in color to the skin around the scar."""
    from PIL import Image, ImageDraw
    x, y = np.array(line).T
    edge = 5 * wide
    box = slice(y.min() - edge, y.max() + edge), slice(x.min() - edge, x.max() + edge)
    drawn = Image.new('L', (4096, 4096))
    ImageDraw.Draw(drawn).line(line, 255, 2 * wide, 'curve')
    scar = np.asarray(drawn)[box] / 255.0
    share = np.clip(1.6 * ndi.gaussian_filter(np.maximum(scar, 0), wide / 3), 0, 1)[..., None]
    around_ = 1 - share[..., 0] + 1e-4
    here, there = image[box], other[box]
    calm = lambda v: np.stack([ndi.gaussian_filter(v[..., k] * around_, wide) / ndi.gaussian_filter(around_, wide) for k in range(v.shape[2])], 2)
    out = image.copy()
    out[box] = here + share * (there + calm(here) - calm(there) - here)
    return out


def textures(out):
    from PIL import Image
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob('*.webp'):
        old.unlink()
    model, looks = load(), resting.looks()

    def furry(color, name):
        """Adds the hair that is painted on the skin."""
        hair = looks['painted'] * read(f'JPBH81-{name}.jpg', 4096)[..., :1] / 255
        return color * (1 - hair) + np.array([int(looks['color'][k:k + 2], 16) for k in (1, 3, 5)]) * hair
    save_ = lambda name, image, quality: Image.fromarray(np.clip(image, 0, 255).astype(np.uint8)).save(out / f'{name}.webp', quality=quality)
    grain = ndi.gaussian_filter(np.random.default_rng(4).normal(size=(4096, 4096)), 1.1)
    grain /= grain.std()

    def haired(color, name):
        amount = ndi.zoom(scalp(model, name, 1024), color.shape[0] // 1024, order=1, grid_mode=True, mode='nearest')
        amount = np.clip(amount * 0.86 + 0.13 * grain * (amount > 0.02), 0, 0.97)[..., None]
        return color * (1 - amount) + np.array([52, 38, 30.0]) * amount, amount[..., 0]

    def finish(part, color, slope, hair=None):
        save_(f'{part}-color', color, 93)
        save_(f'{part}-relief', as_relief(slope), 90)
        # Darker pores and creases shine less.
        light = color.mean(2)[::4, ::4]
        fine = light - ndi.gaussian_filter(light, 12)
        rough, film = np.clip(0.52 - fine / 160, 0.36, 0.75), np.ones_like(fine)
        if hair is not None:
            hair = hair[::4, ::4]
            rough, film = rough + hair * (0.95 - rough), 1 - hair
        # Red is how much oily film lies on the skin, green is how rough it is.
        save_(f'{part}-rough', np.stack([film, rough, rough], 2) * 255, 85)

    # His own face, with the stubble that is painted on it.
    face = read('Jason face.jpg', 4096)
    slope = relief('Jason face N.jpg', size=4096, flips=('Jason face N.jpg',)) + 0.6 * relief('FaceN.jpg', size=4096)
    # The other half of the face has no scars. Its slopes to the side turn around with it.
    face = healed(healed(face, CHIN, 42, face[:, ::-1]), BROW, 50, face[:, ::-1])
    slope = healed(healed(slope, CHIN, 42, np.roll(slope, -330, 1)), BROW, 50, slope[:, ::-1] * [-1, 1])
    color, hair = haired(face, 'Face')
    finish('head', color, slope, hair)
    neck = read('Jason head.jpg', 4096)
    share = read('G8Male Texture Bake Mask.png', 4096, 'L')[..., None] / 255
    plain = warmer(read('DefaultMale_Torso_D01.jpg', 4096))
    torso = furry(plain + share * (neck - plain), 'TorsoNG-L07a')
    slope = relief('TorsoN.jpg', size=4096)
    slope += share * (relief('Jason head N.jpg', size=4096, flips=('Jason head N.jpg',)) - slope)
    color, hair = haired(torso, 'Torso')
    finish('torso', color, slope, hair)
    for part in ('Legs', 'Arms'):
        color = warmer(read(f'DefaultMale_{part}_D01.jpg', 4096))
        finish(part.lower(), furry(color, 'LegsNG') if part == 'Legs' else color, relief(f'{part}N.jpg', size=4096))

    # The penis and scrotum have their own picture, which fades into the skin around them.
    _, places = corners_of(model, 'body', is_(model, 'Jason'))
    own = model['body_uv Dicktator UVs v2'][places]
    there = baked(own % 1, model['body_uv'][places] % 1, 2048)
    warp = read('DicktatorWhiteTextureWarp.png', 2048)
    color = warmer(read('Dicktator_DK_S1_DifM01a.jpg', 2048) * looks['tone'] + warp * (1 - looks['tone']))
    share = read('Dicktator_DK_TM.jpg', 2048, 'L')[..., None] / 255
    finish('groin', look_up(torso, there) * (1 - share) + color * share, relief('PenisNormal.jpg', size=2048) * share + look_up(slope, there) * (1 - share))

    save_('curls-color', np.tile([int(looks['color'][k:k + 2], 16) for k in (1, 3, 5)], (8, 8, 1)), 100)

    save_('eyes-color', read('G8MBaseEyesMap02D_1007.jpg', 1024), 90)
    for page in range(4):
        image = picture(FILES / 'textures' / f'hc_page{page}.png', 2048, 'RGBA')
        red, _, _, alpha = image.split()
        t = np.asarray(red)[..., None] / 255
        strands = 255 * (np.array([0.035, 0.018, 0.010]) * (1 - t) + np.array([0.127, 0.089, 0.066]) * t) ** (1 / 2.2)
        strands = Image.fromarray(strands.astype(np.uint8))
        strands.putalpha(alpha)
        strands.save(out / f'hair{page}-color.webp', quality=88, exact=True)
    alpha = picture(FILES / 'textures' / 'G8MBaseEyelashesMapTR_1006.jpg', 1024, 'L')
    lashes = Image.new('RGB', alpha.size, (12, 10, 9))
    lashes.putalpha(alpha)
    lashes.save(out / 'lashes-color.webp', quality=90, exact=True)


def save(pictures=True):
    from export import OUT
    model = load()
    parts, _ = placed()
    names = model['body_materials'].tolist()
    pieces = []

    def add(organ, title, texture, points, faces, uv, normals):
        uv = uv - np.floor(uv.reshape(-1, 2).min(0) + 1e-6)
        for p, f, t, n in cut(points, faces, uv, normals):
            pieces.append((organ, title, texture, p, f, t, n))

    rows = is_(model, *SKIN)
    points, quads, corners, kind = finer(model, parts['body'], 'body', rows, 1)
    # The groin uses its own places in its own picture.
    _, _, own, _ = finer(dict(model, body_uv=model['body_uv Dicktator UVs v2']), parts['body'], 'body', rows, 1)
    normals = normals_of(points, quads)
    for texture, starts in (('head', ('Face', 'EyeSocket')), ('torso', ('Torso',)), ('groin', ('Jason',)), ('legs', ('Legs', 'Toenails')), ('arms', ('Arms', 'Fingernails'))):
        mine = np.isin(kind, [i for i, n in enumerate(names) if n.startswith(starts)])
        add('skin', 'Skin', texture, points, *triangles(quads[mine], (own if texture == 'groin' else corners)[mine]), normals)
    points, quads, corners, _ = finer(model, parts['body'], 'body', is_(model, 'Teeth'), 1)
    add('skin', 'Mouth', 'mouth', points, *triangles(quads, corners), normals_of(points, quads))
    points, quads, corners, _ = finer(model, parts['body'], 'body', is_(model, 'Sclera', 'Pupils', 'Irises'), 2)
    add('eyes', 'Eyes', 'eyes', points, *triangles(quads, corners), normals_of(points, quads))

    head = parts['body'][np.unique(model['body_quads'][is_(model, 'Face')])]
    middle = (head.min(0) + head.max(0)) / 2
    for key, title, looks_like in (('hair', 'Hair', ('hair0', 'hair1', 'hair2', 'hair3')), ('lashes', 'Eyelashes', (None, 'lashes')), ('curls', 'Pubic hair', ('curls',) * 3)):
        points, quads = parts[key], model[f'{key}_quads']
        corners = model[f'{key}_uv'][model[f'{key}_maps']]
        flat = normals_of(points, quads)
        if key == 'curls':
            soft = flat
        else:
            round_ = points - middle
            round_ /= np.linalg.norm(round_, axis=1)[:, None]
            flat *= np.where((flat * round_).sum(1) < 0, -1, 1)[:, None]
            soft = 0.65 * round_ + 0.35 * flat
            soft /= np.linalg.norm(soft, axis=1)[:, None]
        for texture in dict.fromkeys(t for t in looks_like if t):
            mine = np.isin(model[f'{key}_material'], [i for i, t in enumerate(looks_like) if t == texture])
            if not mine.any():
                continue
            add('hair', title, texture, points, *triangles(quads[mine], corners[mine]), soft)
    for h in write(OUT / 'skin.bin', pieces):
        print(h)
    resting.BUILT.write_text(json.dumps(resting.chosen()))
    if pictures:
        textures(OUT / 'textures')
        print('textures', sum(f.stat().st_size for f in (OUT / 'textures').iterdir()) // 1024, 'KB')


if __name__ == '__main__':
    stages = sys.argv[1:] or ['wrap', 'save']
    if 'wrap' in stages:
        wrap()
    if 'save' in stages:
        save()
