from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi

from human import person, sample, smooth_mesh

HUBMAP = Path(__file__).resolve().parents[2] / '.cache/HuBMAP'
# The source's prostate and the like are left out. Its kidneys and ureters give way to a woman's, which come with their insides and end at her bladder.
KEEP_OUT = ('prostate', 'testes', 'reproductive', 'urethra', 'kidneys', 'ureters', 'bladder')
REPLACED = ('left external iliac artery', 'right external iliac artery', 'left external iliac vein', 'right external iliac vein')

ADDED = {
    'uterus': ('VH_F_Uterus', r'wall|body|fundus|segment|cornua', 'uterus', 'Uterus'),
    'cervix': ('VH_F_Uterus', r'cervix', 'cervix', 'Cervix'),
    'tube-left': ('VH_F_Fallopian_Tube_L', r'.', 'tubes', 'Left fallopian tube'),
    'tube-right': ('VH_F_Fallopian_Tube_R', r'.', 'tubes', 'Right fallopian tube'),
    'ovary-left': ('VH_F_Ovary_L', r'.', 'ovaries', 'Left ovary'),
    'ovary-right': ('VH_F_Ovary_R', r'.', 'ovaries', 'Right ovary'),
    'kidney-left': ('VH_F_Kidney_L', r'kidney_capsule', 'kidneys', 'Left kidney'),
    'kidney-right': ('VH_F_Kidney_R', r'kidney_capsule', 'kidneys', 'Right kidney'),
    'pyramids-left': ('VH_F_Kidney_L', r'renal_pyramid', 'kidneys', 'Left renal pyramids'),
    'pyramids-right': ('VH_F_Kidney_R', r'renal_pyramid', 'kidneys', 'Right renal pyramids'),
    'calyces-left': ('VH_F_Ureter_L', r'renal_pelvis_L|calyx', 'ureters', 'Left renal pelvis and calyces'),
    'calyces-right': ('VH_F_Ureter_R', r'renal_pelvis_R|calyx', 'ureters', 'Right renal pelvis and calyces'),
    'ureter-left': ('VH_F_Ureter_L', r'left_ureter', 'ureters', 'Left ureter'),
    'ureter-right': ('VH_F_Ureter_R', r'right_ureter', 'ureters', 'Right ureter'),
    'lobes-left': ('3d-vh-f-mammary-gland-l', r'lobes', 'glandular', 'Left milk glands'),
    'lobes-right': ('3d-vh-f-mammary-gland-r', r'lobes', 'glandular', 'Right milk glands'),
    'ducts-left': ('3d-vh-f-mammary-gland-l', r'ducts|sinuses', 'glandular', 'Left milk ducts'),
    'ducts-right': ('3d-vh-f-mammary-gland-r', r'ducts|sinuses', 'glandular', 'Right milk ducts'),
    'vagina': (None, None, 'vagina', 'Vagina'),
    'urethra': (None, None, 'urethra', 'Urethra'),
    'symphysis': ('', '', 'cartilage', 'Pubic symphysis'),
    'bladder': (None, None, 'bladder', 'Urinary bladder'),
    'iliac-arteries-left': (None, None, 'arteries', 'Left external iliac artery'),
    'iliac-arteries-right': (None, None, 'arteries', 'Right external iliac artery'),
    'iliac-veins-left': (None, None, 'veins', 'Left external iliac vein'),
    'iliac-veins-right': (None, None, 'veins', 'Right external iliac vein'),
}

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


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


@lru_cache
def pubis():
    """The middle of the joint at the front of her pelvis."""
    import basin
    points = basin.hers()['left hip bone'][0]
    points = points[points[:, 0] < 10]
    return (points.min(0) + points.max(0)) / 2 * [0, 1, 1]


# How much bigger the womb and the ovaries are than those of the HuBMAP body, which are those of an old woman, and how far each kidney is scaled.
WOMB, OVARY, KIDNEY = 1.42, 1.8, {1: 0.74, -1: 0.80}
LIFT = np.radians(16)


@lru_cache
def mouth():
    """The lower end of the cervix. It keeps its place, and the womb grows away from it."""
    import basin
    neck = basin.home(scene('VH_F_Uterus', 'cervix').reshape(-1, 3))
    return neck[neck[:, 2].argsort()[:60]].mean(0)


def as_womb(points):
    # It is turned up a little, which leaves room for the bladder under it.
    c, k = np.cos(LIFT), np.sin(LIFT)
    x, y, z = ((points - mouth()) * WOMB).T
    return np.stack([x, c * y + k * z, -k * y + c * z], 1) + mouth() * [0, 1, 1]


@lru_cache
def ovary(side):
    import basin
    a, b = (basin.home(scene(f'VH_F_Ovary_{s}', '.').reshape(-1, 3)).mean(0) for s in 'LR')
    # A little further in than there, beside the vessels at the edge of the pelvis and not under them.
    return ((a + b * [-1, 1, 1]) / 2 - [8, 0, 0]) * [side, 1, 1], (a if side > 0 else b)


def as_ovary(points, side, size=OVARY):
    to, middle = ovary(side)
    return (points - middle) * size + to


def as_tube(points, side):
    """Starts at the corner of the womb and ends around the ovary."""
    x = np.abs(points[:, 0])
    out = smooth(x.min() + 2, x.min() + 20, x)[:, None]
    return (1 - out) * (as_womb(points) - [6 * side, 0, 0]) + out * as_ovary(points, side, 1.25)


# Millimetres in the fitted female frame. The lower poles reach L3,
# anterior to the transverse processes. Preserve the lower right hilum.
RENAL_SHIFT = {1: np.array([2., -15., -23.]), -1: np.array([-2., -16., -25.])}


@lru_cache
def kidney(side):
    """Where the source's kidney lies in her, and the middle of the one that takes its place."""
    from organs import fit
    from parts import named, raw
    word, letter = ('left', 'L') if side > 0 else ('right', 'R')
    his = fit(f'{word} kidney', 'kidneys', raw(named(f'{word} kidney')[0]).reshape(-1, 3).astype(float))
    new = scene(f'VH_F_Kidney_{letter}', 'kidney_capsule').reshape(-1, 3)
    # Both reach equally high, so that the glands above them stay on top.
    middle = lambda p: np.array([(p[:, 0].min() + p[:, 0].max()) / 2, (p[:, 1].min() + p[:, 1].max()) / 2, p[:, 2].max()])
    # The right one is pressed down by the liver. Both lie in front of the lowest ribs.
    return middle(his) + RENAL_SHIFT[side] + ([2, -2, -4] if side > 0 else [6, -4, -7]), middle(new)


def as_kidney(points, side):
    to, middle = kidney(side)
    return (points - middle) * KIDNEY[side] + to


def as_ureter(points, side):
    """Leaves the kidney at the top and follows the wall of the pelvis to her bladder below."""
    import basin
    low = basin.home(points)
    up = smooth(120, 225, points[:, 2])[:, None]
    out = up * as_kidney(points, side) + (1 - up) * low
    # On the way it lies in front of the long muscle beside the spine, not in it.
    return out + (smooth(870, 925, out[:, 2]) * smooth(1050, 1010, out[:, 2]))[:, None] * [-5 * side, -6, 0]


def thicker(corners, much):
    """Moves a surface outward by a distance."""
    from parts import weld
    points, faces = weld(corners)
    a, b, c = (points[faces[:, k]] for k in range(3))
    n = np.cross(b - a, c - a)
    out = np.stack([np.bincount(faces.ravel(), np.repeat(n[:, k], 3), len(points)) for k in range(3)], 1)
    out /= np.maximum(1e-9, np.linalg.norm(out, axis=1))[:, None]
    inside_out = np.einsum('ij,ij->i', a - points.mean(0), n).sum() < 0
    return (points + (-much if inside_out else much) * out)[faces]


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
    import basin
    corners = as_womb(basin.home(scene('VH_F_Uterus', ADDED['uterus'][1]).reshape(-1, 3)))
    neck = as_womb(basin.home(scene('VH_F_Uterus', 'cervix').reshape(-1, 3)))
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


@lru_cache
def outside():
    """The skin of the model between her legs: its corners, and which of them line the canal that leads to the womb."""
    import panam
    from human import split
    model = panam.load()
    mine = model['body_material'] == model['body_materials'].tolist().index('GENS---torso')
    corners = panam.placed(model)[0]['body'][split(model['body_quads'][mine])]
    middle = corners.mean(1)
    canal = (np.abs(middle[:, 0]) < 18) & (middle[:, 1] > -122) & (middle[:, 2] > 784)
    # One loose fold of it sticks out to the front, near the upper end.
    canal &= (middle[:, 1] > -113.5) | (middle[:, 2] < 815)
    return corners, canal


WALL = 2.8  # how thick the wall around that canal is


def vagina():
    """The wall around the canal that the model has, from its opening up to the cervix, which it takes in like a cup."""
    from scipy.spatial import cKDTree
    from skimage.measure import marching_cubes
    corners, canal = outside()
    skin = corners[canal]
    steps = np.array([(a, b, 8 - a - b) for a in range(9) for b in range(9 - a)]) / 8
    skin = np.einsum('sk,tkj->tsj', steps, skin).reshape(-1, 3)
    step = 0.6
    low = skin.min(0) - 6
    shape = tuple(np.ceil((skin.max(0) + 6 - low) / step).astype(int))
    points = low + (np.stack(np.meshgrid(*[np.arange(n) for n in shape], indexing='ij'), -1) + 0.5) * step
    away = cKDTree(skin).query(points.reshape(-1, 3), workers=4)[0].reshape(shape)
    # Its walls lie against each other nearly everywhere, so what little room is between them counts as part of it.
    solid = away < WALL
    for k in range(shape[2]):
        solid[:, :, k] = ndi.binary_fill_holes(solid[:, :, k])
    field = ndi.distance_transform_edt(~solid) - ndi.distance_transform_edt(solid)
    first, neck = in_cells(added('cervix'), low, shape, step)
    field = np.maximum(field * step, 0.4 - (ndi.distance_transform_edt(~neck) - ndi.distance_transform_edt(neck)) * step)
    field = np.maximum(field, 784.5 - points[..., 2])
    found, faces, _, _ = marching_cubes(np.pad(ndi.gaussian_filter(field, 1.2), 1, constant_values=6.0), 0.0)
    return (low + (found - 0.5) * step)[faces]


def symphysis():
    """The cartilage that joins the two hip bones at the front. The source has none, so it is made to fit between them."""
    import basin
    points = np.concatenate([basin.hers()[n][0] for n in ('left hip bone', 'right hip bone')])
    points = points[(np.abs(points[:, 0]) < 10) & (points[:, 1] < -90)]
    low, high = np.quantile(points[:, 2], [0.03, 0.97])
    path, wide = [], []
    for z in np.linspace(low, high, 7):
        y = points[np.abs(points[:, 2] - z) < 5, 1]
        path.append([0.0, (y.min() + y.max()) / 2, z])
        wide.append([4.0, max(3.0, np.ptp(y) / 2 - 2.0)])
    return tube(np.array(path), wide)


def bladder():
    """Half full, behind the bone at the front and under the womb."""
    import basin
    from skimage.measure import marching_cubes
    from scipy.spatial import cKDTree
    from ways import ball, join
    step = 1.0
    low = pubis() + [-48, -30, -14]
    shape = (96, 84, 76)
    points = low + (np.stack(np.meshgrid(*[np.arange(n) for n in shape], indexing='ij'), -1) + 0.5) * step
    middle = pubis() + [0, 11, 26]
    field = join(ball(points, middle, [36, 24, 19]), ball(points, pubis() + [0, 21, 6], [14, 8, 12]), 8)
    flat = points.reshape(-1, 3)
    near = lambda p, reach: cKDTree(p).query(flat, distance_upper_bound=reach)[0].reshape(shape)
    bone = np.concatenate([basin.hers()[n][0] for n in ('left hip bone', 'right hip bone')])
    field = np.maximum(field, 4.0 - np.minimum(near(bone, 12), 12))
    for key in ('uterus', 'cervix', 'vagina', 'symphysis'):
        first, mask = in_cells(added(key), low, shape)
        away = ndi.distance_transform_edt(~mask) - ndi.distance_transform_edt(mask)
        field = np.maximum(field, 1.8 - away)
    field = ndi.gaussian_filter(np.clip(field, -8, 8), 1.6)
    points, faces, _, _ = marching_cubes(np.pad(field, 1, constant_values=8.0), 0.0)
    return (low + (points - 0.5) * step)[faces]


def in_cells(corners, low, shape, step=1.0):
    from solids import crossings
    return low, np.logical_xor.accumulate(crossings(corners.astype(np.float64), low, np.full(3, step), shape), 1)


@lru_cache
def roof():
    """How high the womb, the tubes, the ovaries and the bladder reach, over a grid of 2 mm. The bowel lies on top of them."""
    low, shape = np.array([-80.0, -200, 780]), (80, 60)
    top = np.full(shape, np.nan)
    for key in ('uterus', 'cervix', 'tube-left', 'tube-right', 'ovary-left', 'ovary-right', 'bladder'):
        points = added(key)
        points = np.concatenate([points.reshape(-1, 3), points.mean(1)])
        i, j = np.floor((points[:, :2] - low[:2]) / 2).astype(int).T
        np.fmax.at(top, (i, j), points[:, 2])
    top = np.where(np.isnan(top), LOWEST, top)
    top = ndi.grey_closing(ndi.grey_dilation(top, 3), 5)
    return low, np.maximum(ndi.gaussian_filter(top, 2.0), np.where(top > LOWEST, top - 2, LOWEST))


LOWEST, CALM = 850.0, 1010.0  # the bowel reaches down to here, and does not move above here


def lifted(points):
    low, top = roof()
    height = ndi.map_coordinates(top, ((points[:, :2] - low[:2]) / 2 - 0.5).T, order=1, mode='nearest') + 3
    z = points[:, 2]
    moved = height + (np.maximum(z, LOWEST) - LOWEST) * (CALM - height) / (CALM - LOWEST)
    return np.stack([points[:, 0], points[:, 1], np.where(z < CALM, np.maximum(z, moved), z)], 1)


def off_bones(points, least):
    """Moves what lies closer to a bone than this away from it."""
    import flesh
    bone = flesh.saved()[1]
    for _ in range(12):
        short = least - flesh.clearance(bone, points)
        ids = np.flatnonzero(short > 0.05)
        if not len(ids):
            break
        p = points[ids]
        out = np.stack([flesh.clearance(bone, p + 2 * e) - flesh.clearance(bone, p - 2 * e) for e in np.eye(3)], 1)
        out /= np.maximum(0.6, np.linalg.norm(out, axis=1))[:, None]
        points = points.copy()
        points[ids] = p + np.minimum(short[ids], 2)[:, None] * out
    return points


@lru_cache
def rim(name):
    """The line of a large vessel along the edge of her pelvis, which is wider than the one it comes from."""
    import basin
    from scipy.spatial import cKDTree
    from organs import fit
    from parts import named, raw
    side = 1 if name.startswith('left') else -1
    points = fit(name, 'veins' if name.endswith('vein') else 'arteries', np.unique(raw(named(name)[0]).reshape(-1, 3).astype(float), axis=0))
    order = points[points[:, 2].argsort()]
    line = np.array([(q.min(0) + q.max(0)) / 2 for q in np.array_split(order, 14)])[1:-1]
    tree = cKDTree(basin.hers()[f'{name.split()[0]} hip bone'][0])
    room = 17.0 if name.endswith('artery') else 10.0
    t = np.linspace(0, 1, len(line))
    # Both ends stay, since other vessels go on from there.
    much = smooth(0, 0.25, t) * smooth(1, 0.75, t)
    for _ in range(30):
        far = tree.query(line)[0]
        line = line + (np.clip(far - room, -1, 0.35) * much)[:, None] * [side, 0, 0]
        line[1:-1] = 0.5 * line[1:-1] + 0.25 * (line[:-2] + line[2:])
    return np.concatenate([line[:1] + (line[0] - line[1]) * 0.8, line, line[-1:] + (line[-1] - line[-2]) * 0.8])


@lru_cache(None)
def added(key):
    model, pattern, kind, _ = ADDED[key]
    if key == 'vagina':
        return vagina()
    if key == 'urethra':
        # Down in front of the vagina, to just in front of its opening.
        return tube([[0, -115.5, 822], [0, -118, 802], [0, -121, 783]], [[3.0, 3.0]] * 3, 24)
    if key == 'symphysis':
        return symphysis()
    if key == 'bladder':
        return bladder()
    if key.startswith('iliac'):
        from ways import curve, sweep
        size = 4.6 if kind == 'arteries' else 5.4
        line = rim(ADDED[key][3].lower())
        return sweep(curve(line), size, around=16, step=2.5)
    if kind == 'glandular':
        import glands
        part, side = key.split('-')
        return glands.build(part, 1 if side == 'left' else -1)
    import basin
    corners = scene(model, pattern)
    side = 1 if key.endswith('left') else -1
    flat = corners.reshape(-1, 3)
    if kind in ('uterus', 'cervix'):
        points, _, faces = basin.shell(corners, 3.0, 7)
        return as_womb(basin.home(points))[faces]
    if kind == 'ovaries':
        return as_ovary(basin.home(flat), side).reshape(-1, 3, 3)
    if kind == 'tubes':
        return thicker(as_tube(basin.home(flat), side).reshape(-1, 3, 3), 0.5)
    if key.startswith('kidney'):
        points, _, faces = basin.shell(corners, 1.5, 10)
        return as_kidney(points, side)[faces]
    if key.startswith('ureter'):
        return thicker(as_ureter(flat, side).reshape(-1, 3, 3), 1.0)
    return as_kidney(flat, side).reshape(-1, 3, 3)


# These come out too small or too large for a woman of her size. Each grows or shrinks around one point: a share of its box from the low corner.
RESIZED = {'gallbladder': (r'gallbladder', 1.44, (0.5, 0.75, 0.85)), 'thymus': (r'thymus', 0.80, (0.5, 0.6, 0.65)),
           'left adrenal': (r'left adrenal', 0.90, (0.3, 0.5, 1.0)), 'right adrenal': (r'right adrenal', 1.10, (0.6, 0.5, 0.2))}

# How far each of them then moves, in mm, to lie beside its neighbors and not in them.
SHIFTED = {'gallbladder': (-1, -2, 6), 'thymus': (-4, 5, 0), 'left adrenal': (2, -12, 10), 'right adrenal': (6, -14, 2)}


@lru_cache
def pivot(key):
    """The place in the source's organ that stays where it is when the organ gets its size."""
    import re

    from organs import fit
    from parts import raw, source_parts
    pattern, _, share = RESIZED[key]
    points = np.concatenate([fit(n, k, raw(f).reshape(-1, 3).astype(float)[::3]) for f, n, k in source_parts() if re.search(pattern, n) and k in ('pancreas', 'gallbladder', 'glands')])
    low, high = points.min(0), points.max(0)
    return low + np.array(share) * (high - low)


def resized(name, points):
    import re
    for key, (pattern, size, _) in RESIZED.items():
        if re.search(pattern, name):
            return pivot(key) + size * (points - pivot(key)) + SHIFTED[key]
    return points


def arrange(kind, points, name='', source=None):
    if name.startswith(('left adrenal', 'right adrenal')):
        return resized(name, points) + RENAL_SHIFT[1 if name.startswith('left') else -1]
    if name.endswith(('renal vein', 'renal artery')) and name.split()[0] in ('left', 'right'):
        side = 1 if name.startswith('left') else -1
        # Keep the aortic/caval junction fixed, including the crossing left vein.
        x = points[:, 0] * side
        return points + smooth(17, 37, x)[:, None] * RENAL_SHIFT[side]
    if kind in ('pancreas', 'gallbladder', 'glands'):
        return resized(name, points)
    if kind == 'bowel':
        out = lifted(points)
        if name in ('colon', 'appendix') or name.endswith(' taenia'):
            # Guide the descending colon in front of the lower left pole
            # before resolving local contacts. Fade across the flexure.
            x, y, z = out.T
            near = smooth(10, 50, x) * smooth(925, 990, z) * smooth(1090, 1040, z)
            out[:, 1] -= 30 * near * smooth(-170, -116, y)
        return out
    if kind == 'rectum':
        import outlet
        return outlet.rectum(source, off_bones(make_room(points, 0.7), 3.0))
    return points
