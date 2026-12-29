from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi

from human import person, sample, smooth_mesh

HUBMAP = Path(__file__).resolve().parents[2] / '.cache/HuBMAP'
KEEP_OUT = ('prostate', 'testes', 'reproductive', 'urethra')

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
    'symphysis': ('', '', 'cartilage', 'Pubic symphysis'),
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


def landmarks(pubis, sacrum, middle):
    low = pubis[np.abs(pubis[:, 0] - middle) < 14].mean(0)
    line = sacrum[np.abs(sacrum[:, 0] - middle) < 12]
    top = line[line[:, 2] > line[:, 2].max() - 45]
    return low, top[top[:, 1].argmin()]


@lru_cache
def pelvic_frame():
    from bones import cloud, place_bone
    placed = lambda n: place_bone(n, cloud(n))
    ours = landmarks(np.concatenate([placed(f'{side} hip bone') for side in ('left', 'right')]), placed('sacrum'), 0)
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
    return (local - [0, 35, 14]) * 1.28 + [0, 49, 26] + to * [0, 1, 1]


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


# The bladder lies behind the pubic bone, below the uterus and in front of the vagina. These are its corners, from the pubic bone.
BLADDER = np.array([[-38.0, 4, -8], [38, 31, 34]])
# The canal that the model has, from its upper end down.
CANAL = np.array([[0.0, -107, 836], [0, -107, 810], [0, -108, 786]])


@lru_cache
def opening():
    points, _, uv = smooth_mesh(person('female'), 'body', 2)
    found = points[(sample('crotch', uv) > 0.6) & (np.abs(points[:, 0]) < 4)]
    return np.array([0.0, np.median(found[found[:, 2] < found[:, 2].min() + 4][:, 1]), found[:, 2].min()])


def symphysis():
    """The cartilage that joins the two hip bones at the front. The source has none, so it is made to fit between them."""
    import bones
    points = np.concatenate([bones.place_bone(n, bones.cloud(n)) for n in ('left hip bone', 'right hip bone')])
    points = points[(np.abs(points[:, 0]) < 10) & (points[:, 1] < -90)]
    low, high = np.quantile(points[:, 2], [0.03, 0.97])
    path, wide = [], []
    for z in np.linspace(low, high, 7):
        y = points[np.abs(points[:, 2] - z) < 5, 1]
        path.append([0.0, (y.min() + y.max()) / 2, z])
        wide.append([6.5, max(3.0, np.ptp(y) / 2 - 1.5)])
    return tube(np.array(path), wide)


def added(key):
    model, pattern, kind, _ = ADDED[key]
    pubis = pelvic_frame()[1] * [0, 1, 1]
    if key == 'vagina':
        mouth = womb()[3]
        return tube([mouth + [0, 0, 6], mouth, *CANAL], [[13, 9], [14, 8], [13, 7], [12, 6], [9, 5]])
    if key == 'urethra':
        end = CANAL[2] + [0, -15, -2]
        start = pubis + [0, 18, -4]
        return tube([start, (start + end) / 2, end], [[3.5, 3.5]] * 3, 16)
    if key == 'symphysis':
        return symphysis()
    if kind == 'glandular':
        import glands
        part, side = key.split('-')
        return glands.build(part, 1 if side == 'left' else -1)
    corners = scene(model, pattern)
    if kind in ('uterus', 'cervix'):
        import trimesh
        hull = trimesh.convex.convex_hull(corners.reshape(-1, 3))
        corners = trimesh.remesh.subdivide_loop(hull.vertices, hull.faces, 1)
        corners = corners[0][corners[1]]
    return in_pelvis(corners)


def arrange(kind, points):
    if kind == 'bladder':
        low, high = points.min(0), points.max(0)
        goal = BLADDER + pelvic_frame()[1] * [0, 1, 1]
        return goal[0] + (points - low) / (high - low) * (goal[1] - goal[0])
    if kind == 'ureters':
        foot = pelvic_frame()[1][2]
        points[:, 2] -= 16 * (1 - smooth(foot + 24, foot + 74, points[:, 2]))
    if kind == 'bowel':
        return make_room(points)
    if kind == 'rectum':
        from organs import join_canal
        return join_canal(make_room(points, 0.7))
    return points


def tuft(body, line_noise):
    up = opening()[2] - 727.0
    from skimage import measure
    from solids import LOW, STEP
    from tissues import layer
    k0, k1 = layer(735 + up), layer(830 + up)
    i0, j1 = int(-70 - LOW[0]), int(-70 - LOW[1])
    part = body[i0:i0 + 140, :j1, k0:k1]
    fine = np.repeat(part, 2, axis=2)
    away = ndi.gaussian_filter(ndi.distance_transform_edt(~fine) - ndi.distance_transform_edt(fine), 1)
    corner = np.array([LOW[0] + i0, LOW[1], LOW[2] + 2 * k0])
    near = np.argwhere(np.abs(away) < 8)
    p = corner + near + 0.5
    p[:, 2] -= up
    width = np.interp(p[:, 2], [742, 760, 790, 806], [13, 22, 46, 52])
    edge = smooth(1.0, 0.72, np.abs(p[:, 0]) / width) * smooth(738, 750, p[:, 2]) * smooth(812, 800, p[:, 2]) * (p[:, 1] < opening()[1] - 12)
    curl = line_noise(p, (2.0, 2.0, 2.0), 41) + 0.6 * line_noise(p, (1.2, 1.2, 1.2), 42)
    field = np.full(away.shape, -4.0, np.float32)
    field[tuple(near.T)] = np.clip(edge * (2.6 + 1.6 * curl) - 0.6 - away[tuple(near.T)], -4, 4)
    field[away < -3] = -4
    field[tuple(near[edge < 0.05].T)] = -4
    points, faces, _, _ = measure.marching_cubes(ndi.gaussian_filter(field, 0.5), 0.0)
    return corner + points + 0.5, faces[:, ::-1]
