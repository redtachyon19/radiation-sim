"""What the two artists' models have in common: reading their faces and writing the skin of the 3D view."""
import gzip
import json

import numpy as np
from scipy.interpolate import RBFInterpolator
from scipy.spatial import cKDTree

import human
from human import FLOOR, base, designed, joint, spread, subdivide, turn

FINGERS = {'thumb': 1, 'f_index': 2, 'f_middle': 3, 'f_ring': 4, 'f_pinky': 5}
ARM = ('upper_arm', 'forearm', 'hand', 'palm', 'thumb', 'f_')


def normals_of(points, quads):
    cross = np.cross(points[quads[:, 2]] - points[quads[:, 0]], points[quads[:, 3]] - points[quads[:, 1]])
    out = np.zeros_like(points)
    for k in range(4):
        np.add.at(out, quads[:, k], cross)
    return out / np.maximum(1e-9, np.linalg.norm(out, axis=1))[:, None]


def finer(model, points, key, rows, rounds):
    """Subdivides part of the model. Gives points, quads, texture corners, and the material of each quad."""
    quads, maps = model[f'{key}_quads'][rows], model[f'{key}_maps'][rows]
    uv, kind = model[f'{key}_uv'], model[f'{key}_material'][rows]
    for _ in range(rounds):
        points, quads = subdivide(points, quads)
        uv, maps = spread(uv, maps)
        kind = np.repeat(kind, 4)
    used, faces = np.unique(quads, return_inverse=True)
    return points[used], faces.reshape(-1, 4), uv[maps], kind


def arranged(model, sex, others, tall, arm_angle, leg_turn, elbow_angle=None):
    """The model at our size and place, with each arm lowered from the shoulder, and bent at the elbow if that has its own angle, and each leg brought in from the hip, in one piece. Gives its parts and its joints."""
    names, heads = model['bones'].tolist(), model['heads'].astype(float)
    body = model['body_points'].astype(float)
    scale = tall / np.ptp(body[:, 2])
    old = designed(sex)
    skin = np.unique(base()[2][base()[4] == 'body'])

    def waist(points, hip, shoulder):
        ring = points[(points[:, 2] > hip + 0.35 * (shoulder - hip)) & (points[:, 2] < hip + 0.5 * (shoulder - hip)) & (np.abs(points[:, 0]) < 90), 1]
        return (ring.min() + ring.max()) / 2
    at = lambda n: heads[names.index(n)][2]
    shift = np.array([0, waist(old[skin], joint(old, 'upperleg01.L head')[2], joint(old, 'upperarm01.L head')[2]) - scale * waist(body, at('thigh.L'), at('upper_arm.L')),
                      FLOOR - scale * body[:, 2].min()])
    size = lambda p: p * scale + shift
    out = {k: size(model[f'{k}_points'].astype(float)) for k in ('body', *others)}
    joints = size(heads)
    index, group, weight = model['weights'].T
    index, group = index.astype(int), group.astype(int)
    groups = model['groups'].tolist()
    # Some groups are masks and not bones, and must not count as something that holds the skin in place.
    weight = weight * np.isin(group, [i for i, n in enumerate(groups) if n in names])
    total = np.bincount(index, weight, len(body))
    assert total.min() > 0
    moved, points = out['body'].copy(), out['body']
    for side, sign in (('L', 1), ('R', -1)):
        mine = lambda n: n.startswith(ARM) and n.endswith(f'.{side}')
        rows = np.isin(group, [i for i, n in enumerate(groups) if mine(n)])
        share = (np.bincount(index[rows], weight[rows], len(body)) / total)[:, None]
        pivot, wrist = joints[names.index(f'upper_arm.{side}')].copy(), joints[names.index(f'hand.{side}')]
        reach = wrist - pivot
        goal = np.array([sign * np.sin(np.radians(arm_angle)), reach[1] / np.linalg.norm(reach), -np.cos(np.radians(arm_angle))])
        spin = turn(reach, goal)
        moved += share * ((points - pivot) @ spin.T + pivot - points)
        on = [i for i, n in enumerate(names) if mine(n)]
        joints[on] = (joints[on] - pivot) @ spin.T + pivot
        if elbow_angle is not None:
            mine = lambda n: n.startswith(ARM) and not n.startswith('upper_arm') and n.endswith(f'.{side}')
            rows = np.isin(group, [i for i, n in enumerate(groups) if mine(n)])
            share = (np.bincount(index[rows], weight[rows], len(body)) / total)[:, None]
            elbow = joints[names.index(f'forearm.{side}')].copy()
            reach = joints[names.index(f'hand.{side}')] - elbow
            a = np.radians(elbow_angle)
            spin = turn(reach, np.array([sign * np.sin(a), reach[1] / np.linalg.norm(reach), -np.cos(a)]))
            moved += share * ((moved - elbow) @ spin.T + elbow - moved)
            on = [i for i, n in enumerate(names) if mine(n)]
            joints[on] = (joints[on] - elbow) @ spin.T + elbow
        # The leg turns at the hip. The foot only goes along, so that it stays flat on the floor.
        a = np.radians(sign * leg_turn)
        spin = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
        hip, ankle = joints[names.index(f'thigh.{side}')].copy(), joints[names.index(f'foot.{side}')].copy()
        step = (ankle - hip) @ spin.T + hip - ankle
        for stems, there in ((('thigh', 'shin'), lambda p: (p - hip) @ spin.T + hip), (('foot', 'tarsal', 'toe', 'big_toe', 'small_toe'), lambda p: p + step)):
            mine = lambda n: n.startswith(stems) and n.endswith(f'.{side}')
            rows = np.isin(group, [i for i, n in enumerate(groups) if mine(n)])
            share = (np.bincount(index[rows], weight[rows], len(body)) / total)[:, None]
            moved += share * (there(points) - points)
            on = [i for i, n in enumerate(names) if mine(n)]
            joints[on] = there(joints[on])
    out['body'] = moved
    grow, low = tall / np.ptp(moved[:, 2]), moved[:, 2].min()
    settle = lambda p: (p - [0, 0, low]) * [grow, grow, grow] + [0, 0, FLOOR]
    out, bones = {k: settle(p) for k, p in out.items()}, dict(zip(names, settle(joints)))
    for i, n in enumerate(groups):
        if 'toe' in n and '.02.' in n:
            toe = out['body'][index[(group == i) & (weight > 0.5)]]
            bones[n.replace('.02.', '.tip.')] = toe[toe[:, 1].argsort()[:8]].mean(0)
    return out, bones


def matches(bones):
    """Joints of the MakeHuman body and where the model has them."""
    pairs = {}
    for s in 'LR':
        for theirs, ours in (('thigh', 'upperleg01'), ('shin', 'lowerleg01'), ('foot', 'foot'), ('upper_arm', 'upperarm01'), ('forearm', 'lowerarm01'), ('hand', 'wrist')):
            pairs[f'{ours}.{s} head'] = bones[f'{theirs}.{s}']
        for n, toe in enumerate(('big_toe', 'small_toe_1', 'small_toe_2', 'small_toe_3', 'small_toe_4'), 1):
            for k in (1, 2):
                pairs[f'toe{n}-{k}.{s} head'] = bones[f'{toe}.0{k}.{s}']
            pairs[f'toe{n}-{2 if n == 1 else 3}.{s} tail'] = bones[f'{toe}.tip.{s}']
        for finger, n in FINGERS.items():
            for k in (1, 2, 3):
                pairs[f'finger{n}-{k}.{s} head'] = bones[f'{finger}.0{k}.{s}']
    return pairs


def around(sex, goal, facing, want, ball, tall):
    """Wraps the MakeHuman body tightly around a model. Gives it as wrapped and as it was before, without breasts, with the points and faces of its skin."""
    from fit import cling, mask_of
    aims, palms = {}, {}
    for s in 'LR':
        for bone, stop in (('upperarm01', 'lowerarm01'), ('lowerarm01', 'wrist'), ('upperleg01', 'lowerleg01'), ('lowerleg01', 'foot'),
                           *((f'finger{n}-{k}', f'finger{n}-{k + 1}') for n in range(1, 6) for k in (1, 2))):
            aims[f'{bone}.{s}'] = want[f'{stop}.{s} head'] - want[f'{bone}.{s} head'], (stop, 'head')
        palms[s] = want[f'finger3-1.{s} head'] - want[f'wrist.{s} head'], want[f'finger2-1.{s} head'] - want[f'finger5-1.{s} head']
    groups, all_quads = base()[4], base()[2]
    used = np.unique(all_quads[groups == 'body'])

    def start(**changes):
        body = human.pose(human.shape(sex, **changes), aims, palms)
        return body * tall / np.ptp(designed(sex)[used][:, 2]) * SIZE
    grown = human.pose(human.shape(sex), aims, palms)
    SIZE = np.ptp(designed(sex)[used][:, 2]) / np.ptp(grown[used][:, 2])
    full = flat = start()
    if sex == 'female':
        thin, average = start(cup=0), start(cup=0.5)
        flat = thin + 0.45 * (thin - average)

    eyes = lambda p: [p[np.unique(all_quads[groups == f'helper-{s}-eye'])].mean(0) for s in 'lr']
    top = lambda p: np.array([0, p[p[:, 2] > p[:, 2].max() - 6][:, 1].mean(), p[:, 2].max()])
    def nose(p, z):
        near = p[(np.abs(p[:, 0]) < 12) & (p[:, 2] > z - 70) & (p[:, 2] < z - 10)]
        return near[near[:, 1] < near[:, 1].min() + 3].mean(0) * [0, 1, 1]
    here = np.array([joint(full, n) for n in want] + eyes(full) + [top(full[used]), nose(full[used], eyes(full)[0][2])])
    their_eyes = [ball[ball[:, 0] > 0].mean(0), ball[ball[:, 0] < 0].mean(0)]
    there = np.array(list(want.values()) + their_eyes + [top(goal), nose(goal, their_eyes[0][2])])
    guide = RBFInterpolator(here, there - here, kernel='linear', smoothing=1)
    guided = full + guide(full)
    index = np.full(len(full), -1)
    index[used] = np.arange(len(used))
    faces = index[all_quads[groups == 'body']]
    free = np.maximum(mask_of('genitals'), mask_of('inside-mouth'))[used] > 0.3
    print('before', np.quantile(cKDTree(goal).query(guided[used][~free])[0], [0.5, 0.9, 0.99]).round(1))
    wrapped = guided.copy()
    wrapped[used] = cling(guided[used], faces, goal, facing, free)
    gap = cKDTree(goal).query(wrapped[used][~free])[0]
    print('gap mm to the model', np.quantile(gap, [0.5, 0.9, 0.99, 1]).round(1))

    # Helpers such as the eyeballs go where the skin around them went.
    rest = np.setdiff1d(np.arange(len(full)), used)
    far, near = cKDTree(guided[used]).query(guided[rest], k=16)
    weight = 1 / (far + 3) ** 2
    move = ((wrapped - guided)[used][near] * weight[..., None]).sum(1) / weight.sum(1)[:, None]
    inner = np.setdiff1d(np.arange(len(full)), np.concatenate([used, *[np.unique(all_quads[groups == g]) for g in np.unique(groups) if 'eye' in g]]))
    wrapped[rest] += move * ~np.isin(rest, inner)[:, None]

    for side in 'lr':
        mine = np.unique(all_quads[groups == f'helper-{side}-eye'])
        shape = designed(sex)[mine]
        eye = ball[ball[:, 0] * (1 if side == 'l' else -1) > 0]
        low, high = eye.min(0), eye.max(0)
        radius = (high - low)[[0, 2]].mean() / 2
        center = np.array([(low[0] + high[0]) / 2, low[1] + radius, (low[2] + high[2]) / 2])
        wrapped[mine] = (shape - (shape.min(0) + shape.max(0)) / 2) * 2 * radius / np.ptp(shape, 0)[[0, 2]].mean() + center
    return wrapped, full, flat, used, all_quads[groups == 'body']


def picture(file, size, mode='RGB'):
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    image = Image.open(file).convert(mode)
    wide = max(image.size)
    return image if wide <= size else image.resize((image.width * size // wide, image.height * size // wide), Image.LANCZOS)


def cut(points, faces, uv, normals, limit=65535):
    """Gives every corner its own texture place, sharing points where it can, and cuts the result to fit 16-bit indices."""
    key = np.concatenate([faces.reshape(-1, 1), np.round(uv.reshape(-1, 2) * 65536).astype(np.int64)], 1)
    _, first, index = np.unique(key, axis=0, return_index=True, return_inverse=True)
    index = index.reshape(-1, 3)
    corner = faces.reshape(-1)[first]
    for start in range(0, len(index), limit // 3) if len(first) > limit else [0]:
        some = index[start:start + limit // 3] if len(first) > limit else index
        used, small = np.unique(some, return_inverse=True)
        yield points[corner[used]], small.reshape(-1, 3), uv.reshape(-1, 2)[first[used]], normals[corner[used]]


def triangles(quads, corners):
    faces, places = np.concatenate([quads[:, :3], quads[:, [0, 2, 3]]]), np.concatenate([corners[:, :3], corners[:, [0, 2, 3]]])
    good = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 2] != faces[:, 0])
    return faces[good], places[good]


def write(file, pieces):
    """Saves the visible skin. Each piece is an organ, a title, a texture, points, triangles, texture places and normals."""
    from export import CENTER, SIZE
    header, v, i = [], 0, 0
    for organ, title, texture, p, f, _, _ in pieces:
        header.append([organ, title, v, len(p), i, f.size, texture])
        v, i = v + len(p), i + f.size
    points = (np.concatenate([p[3] for p in pieces]) - CENTER) / 10 * SIZE
    uv, normals = np.concatenate([p[5] for p in pieces]), np.concatenate([p[6] for p in pieces])
    low, uv_low = points.min(0), uv.min(0)
    scale, uv_scale = float(np.ptp(points, 0).max() / 65535), float(np.ptp(uv, 0).max() / 65535)
    meta = json.dumps(dict(origin=low.round(5).tolist(), scale=scale, vertices=v, indices=i, painted=False, uv=[*uv_low.round(6).tolist(), uv_scale], parts=header)).encode()
    meta += b' ' * (-(len(meta) + 4) % 4)
    blob = b''.join([len(meta).to_bytes(4, 'little'), meta, np.round((points - low) / scale).astype('<u2').tobytes(), np.concatenate([p[4] for p in pieces]).astype('<u2').tobytes(),
                     np.round((uv - uv_low) / uv_scale).astype('<u2').tobytes(), np.round(normals * 32767).astype('<i2').tobytes()])
    file.write_bytes(gzip.compress(blob, 9, mtime=0))
    return header
