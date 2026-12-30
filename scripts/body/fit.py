import numpy as np
from scipy import ndimage as ndi
from scipy import sparse
from scipy.interpolate import RBFInterpolator
from scipy.sparse.linalg import cg, splu
from scipy.spatial import cKDTree
from skimage import measure

from human import ROOT, base, designed, joint, our_joints, person, sample
from solids import LOW, SHAPE, STEP, solid

CELL = 5.0
FILE = ROOT / 'body/fit.npz'


def mask_of(name):
    _, uv, quads, maps, _ = base()
    out = np.zeros(len(base()[0]))
    np.maximum.at(out, quads.ravel(), sample(name, uv[maps.ravel()]))
    return out


def surface_normals(points, quads):
    n = np.cross(points[quads[:, 2]] - points[quads[:, 0]], points[quads[:, 3]] - points[quads[:, 1]])
    out = np.zeros_like(points)
    for k in range(4):
        np.add.at(out, quads[:, k], n)
    return out / np.maximum(1e-9, np.linalg.norm(out, axis=1))[:, None]


def original_body():
    from parts import named, raw
    body = np.zeros(SHAPE, bool)
    for name in ('skin', 'labial part of mouth', 'eyeball'):
        for file in named(name):
            first, mask = solid(raw(file))
            body[tuple(slice(a, a + n) for a, n in zip(first, mask.shape))] |= mask
    neck = int((1400 - LOW[2]) / STEP[2])
    body[:, :, neck:] = ndi.binary_closing(np.pad(body[:, :, neck:], 4), iterations=2)[4:-4, 4:-4, 4:-4]
    body = fill(body)
    tall = ndi.binary_closing(np.pad(body, ((0, 0), (0, 0), (8, 8)), mode='edge'), np.ones((1, 1, 15), bool))[:, :, 8:-8]
    middle = SHAPE[0] // 2
    for side in (slice(0, middle), slice(middle, None)):
        hollow = tall[side].sum((0, 1)) > 1.2 * body[side].sum((0, 1))
        hollow[:int((100 - LOW[2]) / STEP[2])] = False
        body[side] |= tall[side] & hollow
    return fill(body)


def fill(mask):
    for k in range(mask.shape[2]):
        mask[:, :, k] = ndi.binary_fill_holes(mask[:, :, k])
    return mask


def skin_of(body):
    field = ndi.gaussian_filter(np.pad(body, 2).astype(np.float32), (1.5, 1.5, 0.9))
    points, faces, normals, _ = measure.marching_cubes(field, 0.5, step_size=2, gradient_direction='ascent')
    normals = normals / STEP
    normals /= np.maximum(1e-9, np.linalg.norm(normals, axis=1))[:, None]
    return LOW + (points - 2 + 0.5) * STEP, faces, normals


def private():
    from parts import named, raw
    points = np.concatenate([raw(f).reshape(-1, 3) for name in ('testis', 'epididymis', 'penis') for f in named(name)])
    return points[points[:, 1] < -115]


def old_skin(body):
    points, _, normals = skin_of(body)
    keep = cKDTree(private()).query(points)[0] > 14
    return points[keep], normals[keep]


def cling(points, faces, goal, normals, free):
    """Wraps a mesh around another surface, stiffly at first and then ever more closely."""
    n = len(points)
    a = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 3]], faces[:, [3, 0]]])
    a = a[a[:, 0] != a[:, 1]]
    links = sparse.coo_matrix((np.ones(2 * len(a)), (np.r_[a[:, 0], a[:, 1]], np.r_[a[:, 1], a[:, 0]])), (n, n)).tocsr()
    links.data[:] = 1
    laplace = sparse.identity(n) - sparse.diags(1 / np.asarray(links.sum(1)).ravel()) @ links
    tree = cKDTree(goal)
    for stiff, reach in [(400, 70), (200, 50), (100, 40), (50, 30), (20, 25), (8, 20), (3, 15), (1, 12), (0.5, 10), (0.3, 10)]:
        for _ in range(3):
            facing = surface_normals(points, faces)
            far, near = tree.query(points, k=12)
            fits = np.einsum('ijk,ik->ij', normals[near], facing)
            score = np.where(fits > 0.5, far, 1e9)
            best = score.argmin(1)
            found = goal[near[np.arange(n), best]]
            weight = np.where((score.min(1) < reach) & ~free, 1.0, 0.0)
            slide = facing * np.einsum('ij,ij->i', found - points, facing)[:, None]
            move = 0.7 * slide + 0.3 * (found - points)
            system = (sparse.diags(weight) + stiff * laplace.T @ laplace + 1e-6 * sparse.identity(n)).tocsc()
            points = points + splu(system).solve(weight[:, None] * move)
        print(stiff, 'matched', round(weight.mean(), 3), 'gap mm', np.quantile(score.min(1)[weight > 0], [0.5, 0.9, 0.99]).round(1))
    return points


def surface_fit(body):
    quads = base()[2][base()[4] == 'body']
    used = np.unique(quads)
    index = np.full(len(base()[0]), -1)
    index[used] = np.arange(len(used))
    faces = index[quads]
    start = designed('male')
    ours = our_joints()
    names = list(ours)
    here = np.array([joint(start, n) for n in names])
    there = np.array([ours[n] for n in names])
    goal, normals = old_skin(body)
    skin = start[used]
    top = lambda p: np.array([0, p[p[:, 2] > p[:, 2].max() - 6][:, 1].mean(), p[:, 2].max()])
    nose = lambda p, z0, z1: (lambda q: q[q[:, 1] < q[:, 1].min() + 3].mean(0) * [0, 1, 1])(p[(np.abs(p[:, 0]) < 12) & (p[:, 2] > z0) & (p[:, 2] < z1)])
    eye, old_eye = joint(start, 'eye.L head')[2], ours['eye.L head'][2]
    here = np.concatenate([here, [top(skin), nose(skin, eye - 70, eye - 10)]])
    there = np.concatenate([there, [top(goal), nose(goal, old_eye - 70, old_eye - 10)]])
    points = skin + RBFInterpolator(here, there - here, kernel='linear', smoothing=1)(skin)
    free = np.maximum(mask_of('genitals'), mask_of('inside-mouth'))[used] > 0.3
    points = cling(points, faces, goal, normals, free)
    full = start.copy()
    full[used] = points
    return full


def denser(points, quads):
    corners = points[quads]
    steps = np.linspace(0, 1, 5)
    out = [((1 - u) * (1 - v) * corners[:, 0] + u * (1 - v) * corners[:, 1] + u * v * corners[:, 2] + (1 - u) * v * corners[:, 3]) for u in steps for v in steps]
    return np.concatenate(out)


def on_arm():
    from human import skeleton
    _, order, weights = skeleton()
    return weights[:, [i for i, n in enumerate(order) if n.startswith(('upperarm', 'lowerarm', 'wrist', 'finger', 'metacarpal'))]].sum(1)


class Warp:
    def __init__(self, sex, region=None):
        """A region is 'trunk', 'L' or 'R'. Arms and trunk touch in the armpits but do not move together there, so each can have a change of its own.

        In the man's trunk, the bones of girdle.py hold what is around them. 'skin' is the same without them."""
        saved = np.load(FILE)
        source, new = saved['points'], person(sex, True)
        _, _, quads, _, groups = base()
        quads = quads[groups == 'body']
        free = mask_of('inside-mouth') > 0.3
        quads = quads[~free[quads].any(1)]
        whole = denser(source, quads)
        names = [n for n in our_joints()]
        if region:
            held = on_arm()
            left = source[:, 0] > 0
            mine = held < 0.6 if region in ('trunk', 'skin') else (held > 0.35) & (left if region == 'L' else ~left)
            quads = quads[mine[quads].all(1)]
            hand = lambda n: n.startswith(('lowerarm', 'wrist', 'finger'))
            names = [n for n in names if (not hand(n) if region in ('trunk', 'skin') else f'.{region} ' in n and (hand(n) or n.startswith('upperarm')))]
        a, b = denser(source, quads), denser(new, quads)
        anchors = np.array([our_joints()[n] for n in names])
        moved = np.array([joint(new, n) for n in names])
        a, b = np.concatenate([a, anchors]), np.concatenate([b, moved])
        if region == 'trunk':
            import girdle
            before, after = girdle.held()
            # The model's joints are a guess, and the bones are not.
            loose = np.array([not n.startswith(('upperleg', 'pelvis', 'spine05', 'spine04')) for n in names])
            a = np.concatenate([a[:-len(names)], anchors[loose], before])
            b = np.concatenate([b[:-len(names)], moved[loose], after])
        self.low = np.array([-345.0, -270, -40])
        shape = np.array([138, 72, 346])
        cell = np.floor((a - self.low) / CELL).astype(int)
        flat = np.ravel_multi_index(cell.T, shape, mode='clip')
        count = np.bincount(flat, minlength=shape.prod()).astype(float)
        fixed = count > 0
        move = b - a
        known = np.stack([np.bincount(flat, move[:, i], shape.prod()) / np.maximum(1, count) for i in range(3)], 1)
        near = ndi.distance_transform_edt(~fixed.reshape(shape), return_distances=False, return_indices=True)
        guess = known.reshape(*shape, 3)[tuple(near)]
        shell = np.zeros(shape, bool)
        shell[tuple(np.clip(np.floor((whole - self.low) / CELL).astype(int), 0, shape - 1).T)] = True
        inside = (ndi.binary_fill_holes(ndi.binary_closing(shell | fixed.reshape(shape))) | shell) & ~fixed.reshape(shape) if region else ndi.binary_fill_holes(ndi.binary_closing(fixed.reshape(shape))) & ~fixed.reshape(shape)
        self.field = np.stack([relax(guess[..., i], inside) for i in range(3)])

    def back(self, points):
        guess = points.copy()
        for _ in range(12):
            guess += 0.8 * (points - self(guess))
        return guess

    def __call__(self, points):
        at = ((points - self.low) / CELL - 0.5).T
        return points + np.stack([ndi.map_coordinates(f, at, order=1, mode='nearest') for f in self.field], 1)


def relax(values, inside):
    ids = np.full(inside.shape, -1)
    ids[inside] = np.arange(inside.sum())
    at = np.argwhere(inside)
    n = len(at)
    rows, columns, right = [], [], np.zeros(n)
    for axis in range(3):
        for step in (-1, 1):
            other = at.copy()
            other[:, axis] += step
            j = ids[tuple(other.T)]
            free = j >= 0
            rows.append(np.flatnonzero(free))
            columns.append(j[free])
            right[~free] += values[tuple(other[~free].T)]
    matrix = 6 * sparse.identity(n, format='csr') - sparse.coo_matrix((np.ones(sum(map(len, rows))), (np.concatenate(rows), np.concatenate(columns))), (n, n)).tocsr()
    solved, _ = cg(matrix, right, x0=values[inside], rtol=1e-4, maxiter=400, M=sparse.identity(n) / 6)
    out = values.copy()
    out[inside] = solved
    return out


if __name__ == '__main__':
    body = original_body()
    np.savez(FILE, points=surface_fit(body))
