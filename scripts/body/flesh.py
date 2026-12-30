"""Where the soft parts between the bones and the skin go. Each spot moves with the bone it lies nearest to, and what is left over is
made up on the way out to the skin, so that muscles stay on their bones and still fill her shape."""
import re
from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi
from scipy.sparse import csr_matrix
from scipy.spatial import cKDTree
from skimage.segmentation import watershed

import bones
import solids
from fit import FILE, cling, denser, fill, mask_of, relax, surface_normals
from human import base, person, split
from parts import CACHE, source_parts

CELL = 4.0
LOW = np.array([-345.0, -275, -40])
SHAPE = np.array([173, 90, 432])
SAVED = CACHE / 'flesh.npz'
TRUNK = ('vertebra', 'sacrum', 'coccyx', 'rib', 'sternum', 'manubrium', 'xiphoid', 'costal cartilage', 'hip bone', 'atlas', 'axis', 'disk')


def group(name):
    kind = next(k for _, n, k in source_parts() if n == name)
    if name == 'mandible' or 'lower' in name and kind in ('teeth', 'gums'):
        return 'jaw'
    if kind in ('skull', 'teeth', 'gums', 'nose') and name != 'hyoid bone':
        return 'skull'
    if name.split()[-1] in ('radius', 'ulna'):
        return f'{name.split()[0]} forearm'
    return 'trunk' if any(w in name for w in TRUNK) or bones.moves().get(name) is None else name


@lru_cache
def forearm(word):
    """The frames of slices through the forearm, from the elbow to the wrist, in the source and in her. The line from one bone to the other gives the turn."""
    pair = [bones.cloud(f'{word} {b}') for b in ('ulna', 'radius')]
    axis = np.linalg.svd(pair[1][::9] - pair[1][::9].mean(0), full_matrices=False)[2][0]
    axis *= -np.sign(axis[2])
    low, high = (pair[1] @ axis).min() + 14, (pair[1] @ axis).max() - 14
    stops = np.linspace(low, high, 15)
    centers = [[], []], [[], []]
    for i, (bone, name) in enumerate(zip(pair, ('ulna', 'radius'))):
        there = bones.use(bones.moves()[f'{word} {name}'], bone)
        for t in stops:
            near = np.abs(bone @ axis - t) < 7
            for k, p in enumerate((bone, there)):
                centers[k][i].append((p[near].min(0) + p[near].max(0)) / 2)
    out = []
    for ulna, radius in centers:
        ulna, radius = np.array(ulna), np.array(radius)
        middle = (ulna + radius) / 2
        along = np.gradient(middle, axis=0)
        along /= np.linalg.norm(along, axis=1)[:, None]
        across = radius - ulna
        across = ndi.gaussian_filter1d(across / np.linalg.norm(across, axis=1)[:, None], 1, axis=0, mode='nearest')
        across -= np.einsum('ij,ij->i', across, along)[:, None] * along
        across /= np.linalg.norm(across, axis=1)[:, None]
        out.append((middle, np.stack([across, np.cross(along, across), along], 1)))
    return axis, stops, *out


def twist(word, points):
    axis, stops, (a, frame_a), (b, frame_b) = forearm(word)
    t = np.interp(points @ axis, stops, np.arange(len(stops)))
    i = np.minimum(t.astype(int), len(stops) - 2)
    out = np.zeros_like(points)
    length = np.linalg.norm(b[-1] - b[0]) / np.linalg.norm(a[-1] - a[0])
    for k, share in ((i, 1 - (t - i)), (i + 1, t - i)):
        inner = np.einsum('nij,nj->ni', frame_a[k], points - a[k]) * [bones.ARM, bones.ARM, length]
        out += share[:, None] * (b[k] + np.einsum('nji,nj->ni', frame_b[k], inner))
    return out


def carry(name, points):
    if name.endswith('forearm'):
        return twist(name.split()[0], points)
    if name in ('jaw', 'skull', 'trunk'):
        return {'jaw': bones.jaw, 'skull': bones.skull, 'trunk': bones.trunk}[name](points)
    return bones.use(bones.moves()[name], points)


def cells(points):
    return np.ravel_multi_index(np.floor((points - LOW) / CELL).astype(int).T, SHAPE, mode='clip')


def average(at, values):
    count = np.bincount(at, minlength=SHAPE.prod()).astype(float)
    return count.reshape(SHAPE) > 0, np.stack([(np.bincount(at, values[:, i], SHAPE.prod()) / np.maximum(1, count)).reshape(SHAPE) for i in range(3)])


def look(field, points):
    at = ((points - LOW) / CELL - 0.5).T
    return np.stack([ndi.map_coordinates(f, at, order=1, mode='nearest') for f in field], 1)


def soften(field, mask, sigma):
    weight = ndi.gaussian_filter(mask.astype(np.float32), sigma)
    return np.stack([np.where(mask, ndi.gaussian_filter(np.where(mask, f, 0), sigma) / np.maximum(1e-6, weight), f) for f in field])


def breasts(points, normals):
    """The front of the chest, where the skin lies on the breast and says nothing about the muscle below."""
    x, y, z = points.T
    return (np.abs(x) < 165) & (z > 1090) & (z < 1330) & (normals[:, 1] < -0.15)


def interior(corners):
    """The cells inside a closed surface."""
    first, mask = solids.solid(corners)
    whole = np.zeros(solids.SHAPE, bool)
    whole[tuple(slice(a, a + n) for a, n in zip(first, mask.shape))] = mask
    at = np.argwhere(fill(whole)[::2, ::2])
    out = np.zeros(SHAPE, bool)
    out.flat[cells(solids.LOW + (at * [2, 2, 1] + 0.5) * solids.STEP)] = True
    return out


def build():
    source, quads, groups = np.load(FILE)['points'], base()[2], base()[4]
    quads = quads[groups == 'body']
    quads = quads[~(mask_of('inside-mouth') > 0.3)[quads].any(1)]
    used, faces = np.unique(quads, return_inverse=True)
    faces = faces.reshape(quads.shape)
    skin = source[used]

    names = [n for n in bones.files()]
    hard = np.concatenate([bones.cloud(n) for n in names])
    moved = np.concatenate([bones.place_bone(n, bones.cloud(n)) for n in names])
    kinds = sorted({group(n) for n in names})
    label = np.concatenate([np.full(len(bones.cloud(n)), kinds.index(group(n)) + 1) for n in names])

    inside = interior(source[split(base()[2][groups == 'body'])])
    inside.flat[cells(denser(skin, faces))] = True
    inside.flat[cells(hard)] = True
    seeds = np.zeros(SHAPE.prod(), int)
    seeds[cells(hard)] = label
    region = watershed(ndi.distance_transform_edt(seeds.reshape(SHAPE) == 0), seeds.reshape(SHAPE), mask=inside)
    print('inside litres', round(inside.sum() * CELL ** 3 / 1e6, 1), 'without a bone', int((inside & (region == 0)).sum()))

    first = np.zeros((3, *SHAPE))
    for i, name in enumerate(kinds, 1):
        at = np.argwhere(region == i)
        if len(at):
            middle = LOW + (at + 0.5) * CELL
            first[(slice(None), *at.T)] = (carry(name, middle) - middle).T
    known = inside & (region > 0)
    near = ndi.distance_transform_edt(~known, return_distances=False, return_indices=True)
    fixed, exact = average(cells(hard), moved - hard)
    for sigma in (4, 3, 2):
        first = soften(first, known, sigma)
        first = np.where(fixed, exact, first)
    first = first[(slice(None), *near)]

    start = skin + look(first, skin)
    body = person('female')
    normals = surface_normals(body, base()[2][groups == 'body'])
    goal = denser(body, quads)
    facing = denser(normals, quads)
    facing /= np.maximum(1e-9, np.linalg.norm(facing, axis=1))[:, None]
    free = breasts(skin, surface_normals(skin, faces))
    fitted = cling(start, faces, goal, facing, free)
    # Both wraps share their points, so on the face the lips and eyelids can go exactly where hers are.
    from female import smooth
    front = smooth(-105, -135, skin[:, 1]) * smooth(1455, 1475, skin[:, 2])
    away = np.linalg.norm(body[used] - fitted, axis=1)
    print('face slid by mm', np.quantile(away[front > 0.9], [0.5, 0.9, 1]).round(1))
    fitted = fitted + front[:, None] * (body[used] - fitted)
    print('skin moved after the bones, mm', np.quantile(np.linalg.norm(fitted - start, axis=1)[~free], [0.5, 0.9, 0.99, 1]).round(1))

    whole = ~free[faces].any(1)
    at = denser(skin, faces[whole])
    there = denser(fitted, faces[whole])
    rim, rest = average(cells(at), there - at - look(first, at))
    rest = np.where(rim & ~fixed, rest, 0)
    held = fixed | rim
    field = first + np.stack([relax(r[tuple(ndi.distance_transform_edt(~held, return_distances=False, return_indices=True))], inside & ~held) for r in rest])
    field = field[(slice(None), *ndi.distance_transform_edt(~inside, return_distances=False, return_indices=True))]
    np.savez(SAVED, field=field.astype(np.float32), bone=bone_field(bones.shape), his=bone_field(lambda name: bones.cloud(name).reshape(-1, 3, 3)), inside=inside, start=start, fitted=fitted, skin=skin, faces=faces, free=free)


def bone_field(place):
    """How far each spot is from the bones, below zero inside them, on cells of 2 mm."""
    whole = np.zeros(tuple(n // k for n, k in zip(solids.SHAPE, (2, 2, 1))), bool)
    for name, file in bones.files().items():
        if name.endswith('tooth') or 'gingiva' in name or 'nasal cart' in name:
            continue
        first, mask = solids.solid(place(name))
        at = np.argwhere(mask) + first
        whole[at[:, 0] // 2, at[:, 1] // 2, at[:, 2]] = True
    away = np.empty(whole.shape, np.float32)
    half = whole.shape[2] // 2
    for part, room in ((slice(0, half), slice(0, half + 12)), (slice(half, None), slice(half - 12, None))):
        near = ndi.distance_transform_edt(~whole[:, :, room]) - ndi.distance_transform_edt(whole[:, :, room])
        away[:, :, part] = near[:, :, slice(0, half) if part.start == 0 else slice(12, None)] * 2
    return np.clip(ndi.gaussian_filter(away, 0.6), -14, 14).astype(np.float16)


@lru_cache
def saved():
    from pathlib import Path
    here = Path(__file__).parent
    if not SAVED.exists() or SAVED.stat().st_mtime < max(f.stat().st_mtime for f in (FILE, CACHE / 'wrapped.npz', here / 'flesh.py', here / 'bones.py', here / 'basin.py')):
        build()
    kept = np.load(SAVED)
    return kept['field'], kept['bone'].astype(np.float32), kept['his'].astype(np.float32)


def field():
    return saved()[0]


def clearance(field, points):
    return ndi.map_coordinates(field, ((points - solids.LOW) / 2 - 0.5).T, order=1, mode='nearest')


def off_bone(points, own):
    """Keeps every point as far off the bone as it is in the source, so that muscles neither sink into her bones nor come loose from them."""
    bone = saved()[1]
    goal = 0.8 * np.minimum(own, 6) + 0.8 * np.clip(own, 0, 1)
    for _ in range(5):
        short = goal - clearance(bone, points)
        near = np.flatnonzero((short > 0.05) & (own > 0))
        if not len(near):
            break
        p = points[near]
        out = np.stack([clearance(bone, p + 1.5 * e) - clearance(bone, p - 1.5 * e) for e in np.eye(3)], 1)
        out /= np.maximum(0.6, np.linalg.norm(out, axis=1))[:, None]
        points = points.copy()
        points[near] = p + 0.8 * short[near, None] * out
    return points


def signed(points, faces):
    a, b, c = (points[faces[:, k]] for k in range(3))
    return np.einsum('ij,ij->i', a - points.mean(0), np.cross(b - points.mean(0), c - points.mean(0))).sum() / 6


def volume(points, faces):
    return abs(signed(points, faces))


@lru_cache
def limb_end(part, side):
    """The bones of a hand or a foot, each with a tree to find how far off it is. Bones that move together count as one."""
    word = 'left' if side == 'L' else 'right'
    if part == 'hand':
        mine = [n for n in bones.files() if word in n and any(w in n for w in ('finger', 'thumb', 'metacarpal', *bones.CARPALS))]
        near = [f'{word} radius', f'{word} ulna']
    else:
        mine = [n for n in bones.files() if word in n and any(w in n for w in ('toe', 'metatarsal', 'cuneiform', 'cuboid', 'talus', 'calcaneus', 'foot'))]
        near = [f'{word} tibia', f'{word} fibula']
    sets = {}
    for name in mine + near:
        move = bones.moves()[name]
        sets.setdefault(f'{word} forearm' if part == 'hand' and name in near else np.round(np.r_[move[0].ravel(), move[1]], 3).tobytes(), []).append(name)
    return [(key if isinstance(key, str) else names[0], cKDTree(np.concatenate([bones.cloud(n) for n in names]))) for key, names in sets.items()]


def fine(points):
    """Hands and feet are too fine for the cells, so there each point goes straight with the bones around it. Gives where to, and how far that counts."""
    from female import smooth
    out, share = np.zeros_like(points), np.zeros(len(points))
    joints = bones.our_joints()
    for side, sign in (('L', 1), ('R', -1)):
        wrist, knuckle, ankle = joints[f'wrist.{side} head'], joints[f'finger3-1.{side} head'], joints[f'foot.{side} head']
        along = (knuckle - wrist) / np.linalg.norm(knuckle - wrist)
        for part, much in (('hand', smooth(-110, -55, (points - wrist) @ along) * (np.linalg.norm(points - wrist, axis=1) < 260) * (np.abs(points[:, 0]) > abs(wrist[0]) - 75)),
                           ('foot', smooth(ankle[2] + 45, ankle[2] + 10, points[:, 2]))):
            ids = np.flatnonzero((much > 0) & (points[:, 0] * sign > 0))
            if not len(ids):
                continue
            p, total, to = points[ids], 0, 0
            for name, tree in limb_end(part, side):
                w = (1 / (tree.query(p)[0] + 0.7) ** 4)[:, None]
                total, to = total + w, to + w * carry(name, p)
            out[ids], share[ids] = to / total, much[ids]
    return out, share


# Her mouth: half its width, the height of the line between the lips, and how far the ring muscle reaches to the side, up and down from there.
MOUTH = dict(corner=20.0, line=1427.2, side=29.0, up=17.0, down=17.0)


def onto_lips(source):
    """The ring muscle of the mouth, laid into her lips. Every point keeps its place around the ring, across it and through its thickness."""
    import truth
    x, z = source[:, 0] + 0.65, source[:, 2] - 1468.5
    angle, away = np.arctan2(z, x), np.hypot(x, z)
    bins = 90
    at = (angle + np.pi) / (2 * np.pi) * bins
    k = at.astype(int) % bins
    inner, outer = np.full(bins, np.inf), np.zeros(bins)
    np.minimum.at(inner, k, away)
    np.maximum.at(outer, k, away)
    inner, outer = (np.interp(at - 0.5, np.arange(-1, bins + 1), np.pad(ndi.gaussian_filter1d(v, 1.5, mode='wrap'), 1, mode='wrap')) for v in (inner, outer))
    across = np.clip((away - inner) / (outer - inner), 0, 1)
    front, back = outline(source, 2.0)
    through = np.clip((source[:, 1] - front) / np.maximum(1.5, back - front), 0, 1)
    c, s = np.cos(angle), np.sin(angle)
    rim = np.stack([outer * c * MOUTH['side'] / 31.0, outer * s * np.where(s > 0, MOUTH['up'] / 23.2, MOUTH['down'] / 20.7)], 1)
    slit = np.stack([MOUTH['corner'] * c, 0.35 * s], 1)
    flat = (1 - across)[:, None] * slit + across[:, None] * rim
    out = np.stack([flat[:, 0], np.zeros(len(flat)), MOUTH['line'] + flat[:, 1]], 1)
    spot = out.copy()
    spot[:, 2] = np.minimum(spot[:, 2], 1441.0)
    out[:, 1] = truth.lip_front(spot) + 1.6 + through * np.clip(back - front, 2.0, 4.5)
    return out, across


@lru_cache
def lip_shift():
    """How far the outer edge of that ring moved, and from where."""
    from parts import named, raw
    source = np.unique(raw(named('orbicularis oris')[0]).reshape(-1, 3).astype(float), axis=0)
    before, (after, across) = base_fit(source), onto_lips(source)
    edge = across > 0.6
    return cKDTree(before[edge]), (after - before)[edge]


def into_lips(points, name, source):
    """Fits the muscles around the mouth to her lips. The others follow the edge of the ring, so that they stay joined to it."""
    import truth
    from female import smooth
    if name == 'orbicularis oris':
        return onto_lips(source)[0]
    tree, shift = lip_shift()
    far, at = tree.query(points, k=40)
    share = 1 / (far + 1.5) ** 2
    points = points + (shift[at] * share[..., None]).sum(1) / share.sum(1)[:, None] * smooth(24, 2, far[:, 0])[:, None]
    much = ((np.abs(points[:, 0]) < 50) & (points[:, 2] > 1392) & (points[:, 2] < 1468) & (points[:, 1] < -125)).astype(float)
    return truth.ease(points, truth.mouth(), 0.9, 3.0, much)


def spread(values, faces, rounds):
    """Evens out values over a surface."""
    pairs = np.unique(np.sort(np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), 1), axis=0)
    a, b = np.concatenate([pairs, pairs[:, ::-1]]).T
    near = csr_matrix((np.ones(len(a)), (a, b)), shape=(len(values),) * 2)
    count = np.maximum(1, np.asarray(near.sum(1)).ravel()).reshape((-1,) + (1,) * (values.ndim - 1))
    for _ in range(rounds):
        values = 0.5 * values + 0.5 * (near @ values) / count
    return values


def out_of_armpit(points, name, faces):
    """Below the armpit, muscles of the arm stay in the arm and muscles of the trunk in the trunk. Those that run from one to the other cross above it."""
    import truth
    from female import smooth
    x, z = np.abs(points[:, 0]), points[:, 2]
    if not ((x > 80) & (x < 200) & (z > 1100) & (z < 1300)).any():
        return points
    trunk, arms, top = truth.armpits()
    if re.search(truth.CROSSING, name):
        beyond = spread(smooth(4, -8, trunk(points)[0]) * smooth(1290, 1275, z) * (x > 90) * (z > 1150), faces, 200)
        low, high, floor = 1190.0, 1290.0, top + 5.0
        lift = (floor - low) * np.clip((high - z) / (high - low), 0, 1)
        points = points + np.stack([0 * z, 0 * z, beyond * lift], 1)
    mine, other = (arms, trunk) if re.search(truth.ARM, name) else (trunk, arms)
    for _ in range(3):
        x, z = np.abs(points[:, 0]), points[:, 2]
        much = smooth(80, 95, x) * smooth(215, 195, x) * smooth(1095, 1120, z) * smooth(1300, 1280, z) * smooth(24, 8, -other(points)[0])
        if not (much > 0).any():
            break
        points = points + spread(truth.ease(points, mine, 2.5, 7.0, much) - points, faces, 12)
    # Evening the steps out can leave an edge just outside the skin, as in the fold in front of the armpit. This catches it.
    x, z = np.abs(points[:, 0]), points[:, 2]
    much = ((x > 90) & (x < 200) & (z > 1110) & (z < 1290)) * smooth(24, 8, -other(points)[0])
    points = truth.ease(points, mine, 2.2, 3.5, much)
    if re.search('pectoralis|coracobrachialis', name):
        points = points + spread(truth.behind_crease(points) - points, faces, 6)
        points = truth.behind_crease(points)
    return points


WALL = ('external oblique', 'internal oblique', 'transversus abdominis', 'rectus abdominis', 'pyramidalis', 'linea alba')
# The lines on her belly, read from the model: how far out and how high. The first follows the arch of her ribs down into the outer edge of
# the abs, the others cross them above the navel and beside it.
LINES = (np.array([[0, 1110], [10, 1105], [20, 1097], [35, 1083], [45, 1073], [51, 1060], [54, 1047]], float),
         np.array([[0, 1048], [25, 1047], [54, 1044]], float), np.array([[0, 997], [20, 994], [62, 992]], float))
# The outer edge of her abs: how high and how far out.
EDGE = np.array([[880, 52], [900, 56], [940, 58], [960, 60], [985, 62], [1015, 62], [1045, 55], [1065, 56], [1110, 62]], float)


def groove(points):
    """How far each point is from the nearest line across her abs."""
    dots = np.concatenate([np.stack([np.interp(np.linspace(0, 1, 200), np.linspace(0, 1, len(v)), v[:, k]) for k in (0, 1)], 1) for v in LINES])
    return cKDTree(dots).query(np.stack([np.abs(points[:, 0]), points[:, 2]], 1))[0]


def around(points):
    """Where a point of the belly wall lies on a grid around the waist."""
    return np.stack([np.degrees(np.arctan2(points[:, 0], -95 - points[:, 1])) / 4 + 30, (points[:, 2] - 800) / 8])


@lru_cache
def wall():
    """How much too deep the belly wall lies. Her abs show, so there is little fat over them."""
    from parts import raw
    points = np.concatenate([base_fit(np.unique(raw(f).reshape(-1, 3).astype(float), axis=0)) for f, n, _ in source_parts() if n.endswith(('external oblique', 'rectus abdominis', 'linea alba'))])
    i, k = np.round(around(points)).astype(int)
    keep = (i >= 0) & (i < 61) & (k >= 0) & (k < 52)
    least = np.full((61, 52), np.inf)
    np.minimum.at(least, (i[keep], k[keep]), bones.under(points[keep])[0])
    near = ndi.distance_transform_edt(np.isinf(least), return_distances=False, return_indices=True)
    return ndi.gaussian_filter(ndi.median_filter(least[tuple(near)], 5), 1.5)


def forward(points):
    from female import smooth
    d, inward = bones.under(points)
    over = ndi.map_coordinates(wall(), around(points), order=1, mode='nearest')
    side = np.abs(np.degrees(np.arctan2(points[:, 0], -95 - points[:, 1])))
    much = np.clip(over - np.interp(side, [30, 70], [4.0, 6.0]), 0, 18) * smooth(105, 75, side) * smooth(845, 900, points[:, 2]) * smooth(1150, 1095, points[:, 2]) * smooth(over + 45, over + 25, d)
    return points - much[:, None] * inward


@lru_cache
def loose_ribs():
    points = np.concatenate([bones.place_bone(n, bones.cloud(n)) for n in bones.files() if ('rib' in n.split() or 'costal' in n) and any(w in n for w in ('ninth', 'tenth', 'eleventh', 'twelfth'))])
    return cKDTree(points), bones.under(points)[0]


def over_ribs(points):
    """The free ends of the lowest ribs lie under the outer sheet of the wall."""
    tree, deep = loose_ribs()
    for _ in range(3):
        d, inward = bones.under(points)
        far, at = tree.query(points, k=24, distance_upper_bound=11)
        least = np.where(np.isfinite(far), np.append(deep, np.inf)[at], np.inf).min(1)
        points = points - np.clip(d - np.maximum(1.7, least - 1.5), 0, 8)[:, None] * inward
    return points


def outline(points, size=4.0, blur=1.5):
    """The front and the back of a sheet seen from the front, evened out over its neighborhood. Gives both at each of its points."""
    cell = np.round((points[:, [0, 2]] - points[:, [0, 2]].min(0)) / size).astype(int)
    shape = tuple(cell.max(0) + 1)
    out = []
    for sign in (1, -1):
        grid = np.full(shape, np.inf)
        np.minimum.at(grid, tuple(cell.T), sign * points[:, 1])
        near = ndi.distance_transform_edt(np.isinf(grid), return_distances=False, return_indices=True)
        grid = ndi.gaussian_filter(ndi.median_filter(grid[tuple(near)], 3), blur)
        out.append(sign * ndi.map_coordinates(grid, (points[:, [0, 2]] - points[:, [0, 2]].min(0)).T / size, order=1, mode='nearest'))
    return out


# The white line down the middle: how high and half how wide. It opens around the navel and closes below it, like the groove on her belly.
MIDDLE = np.array([[860, 2.0], [920, 2.2], [945, 3.5], [962, 6.5], [978, 8.5], [994, 7.0], [1015, 5.0], [1060, 4.5], [1110, 4.0], [1130, 5.0]], float)


def shape_middle(points):
    import truth
    from female import smooth
    z = points[:, 2]
    rows = np.arange(z.min(), z.max() + 8, 8.0)
    now = np.array([np.abs(points[np.abs(z - v) < 7, 0]).max(initial=1.0) for v in rows])
    points = points * np.stack([np.interp(z, rows, np.interp(rows, *MIDDLE.T) / now), 0 * z + 1, 0 * z + 1], 1)
    front, back = outline(points)
    skin, relief = truth.on_belly(points)
    # It lies just in front of the muscles on both sides, at the bottom of the groove.
    goal = skin + 3.8 - 0.6 * np.clip(relief, -4, 4)
    return points + np.stack([0 * z, np.clip(goal - front, -14, 14) * smooth(870, 900, z) * smooth(1118, 1088, z), 0 * z], 1)


def shape_abs(points):
    """The abs take the outline and the bumps and grooves of her own belly. Under the breasts the skin says nothing, so that part is left."""
    import truth
    from female import smooth
    x, z = np.abs(points[:, 0]), points[:, 2]
    rows = np.arange(870, 1125, 8.0)
    now = np.array([np.percentile(x[np.abs(z - r) < 6], 99.5) for r in rows])
    ratio = np.interp(z, rows, ndi.gaussian_filter1d(np.interp(rows, *EDGE.T) / now, 1.5))
    ratio = 1 + (ratio - 1) * smooth(5, 30, x) * smooth(870, 895, z) * smooth(1120, 1090, z)
    points = points * np.stack([ratio, 0 * z + 1, 0 * z + 1], 1)
    x = np.abs(points[:, 0])
    front, back = outline(points)
    much = np.clip((back - points[:, 1]) / np.maximum(4, back - front), 0, 1) ** 1.5
    # Above the arch the skin shows the ribs and the shadow of the breasts, not the abs. There the shift at the arch fades out.
    over = np.maximum(0, z - np.interp(x, *LINES[0].T) - 3)
    low = np.stack([points[:, 0], points[:, 1], z - over], 1)
    skin, relief = truth.on_belly(low)
    at = cKDTree(points[:, [0, 2]]).query(low[:, [0, 2]], k=12)[1]
    # The only dents are the lines themselves, so that the white bands lie at the bottom of them. Between them the muscle bulges as her skin does.
    side = smooth(44, 56, x) + smooth(12, 4, x)
    bump = np.where(relief > 0, 1.6 * relief, 0.8 * relief * side)
    goal = skin + relief + 5.5 - np.clip(bump, -4, 5)
    follow = np.clip(goal - front[at].mean(1), -14, 14) * smooth(45, 0, over)
    # The man whose muscle this was has creases of his own above the arch. She has none there, so only the broad curve of that part is kept.
    above = smooth(0, 8, over)
    plain = outline(points, blur=6.0)[0] + follow
    arch = np.abs(z - np.interp(x, *LINES[0].T)) < 12
    line = np.where(arch, 5.0, 3.5) * np.exp(-(groove(points) / 4.5) ** 2) * smooth(4, 10, x)
    wanted = (1 - above) * goal + above * plain + line
    share = much * smooth(880, 920, z) * smooth(1190, 1176, z)
    # A sheet of points has no exact front, so it is drawn onto the wanted surface in a few steps.
    for _ in range(5):
        now = outline(points, size=2.5, blur=0.6)[0]
        points = points + np.stack([0 * x, share * np.clip(wanted - now, -14, 14), 0 * x], 1)
    return points


def around_canal(points, name, faces):
    """The model has the canals of the bowel and of the vagina. The ring muscle lies around the first, and the muscles of the pelvic floor go around both."""
    import outlet
    from place import tuck
    if name == 'external anal sphincter':
        out = points.copy()
        out[faces.ravel()] = outlet.ring(points[faces.ravel()])
        return tuck(out, 2.0, 5.0)
    return outlet.around(outlet.around(points, front=True))


def prepare():
    import groin
    import hips
    import truth
    saved()
    hips.prepare()
    wall()
    loose_ribs()
    truth.belly()
    truth.waist()
    groin.prepare()
    lip_shift()
    truth.crease()
    truth.roof()
    truth.mouth()


def base_fit(points):
    return fit(np.repeat(points, 3, 0), '')[::3]


def fit(corners, name=''):
    import groin
    import hips
    import truth
    from place import tuck
    points, index = np.unique(corners, axis=0, return_inverse=True)
    source = points
    own = clearance(saved()[2], points)
    straight, share = fine(points)
    share = share[:, None]
    points = tuck((1 - share) * (points + look(field(), points)) + share * straight, 2.5, 8.0)
    # The cells of the bone field are as coarse as a finger, so points that went with their bones are left as they are.
    points = points + (1 - share) * (off_bone(points, own) - points)
    points = tuck(points, 1.6, 3.0)
    faces = index.reshape(-1, 3)
    if name and re.search(hips.MUSCLES, name):
        points = hips.fill(points, name)
    if name.endswith(WALL):
        points = forward(points)
        if name.endswith('external oblique'):
            points = over_ribs(points)
    if name.endswith('rectus abdominis'):
        points = shape_abs(points)
        # A few points at its outer edge can overshoot. None may come closer to her skin than this.
        points = truth.ease(points, truth.waist(), 2.0, 3.0, ((points[:, 2] > 860) & (points[:, 2] < 1180)).astype(float))
    if name == 'linea alba':
        points = shape_middle(points)
    if name and groin.touches(name):
        points = groin.close(points, name)
    if name == 'external anal sphincter' or name.endswith(('puborectalis', 'pubococcygeus', 'iliococcygeus')):
        points = around_canal(points, name, faces)
    if name and re.search(truth.FACE, name):
        points = into_lips(points, name, source)
    if name:
        points = out_of_armpit(points, name, faces)
    before, after = volume(corners[:, None].reshape(-1, 3), np.arange(len(corners)).reshape(-1, 3)), volume(points, faces)
    # A muscle that came out much thinner than the rest gets its thickness back.
    for _ in range(4):
        short = 0.5 * before - volume(points, faces)
        if after > 0.42 * before or short <= 0 or name.endswith((*WALL, 'sphincter')) or not name or re.search(truth.FACE, name):
            break
        a, b, c = (points[faces[:, k]] for k in range(3))
        n = np.cross(b - a, c - a)
        out = np.stack([np.bincount(faces.ravel(), np.repeat(n[:, k], 3), len(points)) for k in range(3)], 1)
        out /= np.maximum(1e-9, np.linalg.norm(out, axis=1))[:, None]
        points = points + min(1.2, short / (np.linalg.norm(n, axis=1).sum() / 2)) * np.sign(signed(points, faces)) * out
        points = tuck(points + (1 - share) * (off_bone(points, own) - points), 1.6, 3.0)
    if re.search('pectoralis|coracobrachialis', name):
        points = truth.behind_crease(points)
    if re.search(truth.CROSSING + '|coracobrachialis', name):
        points = points + spread(truth.above_roof(points) - points, faces, 6)
        points = truth.above_roof(points)
    return points[index.ravel()]


if __name__ == '__main__':
    build()
