import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

from human import base, person, sample, smooth_mesh, split

SKIN = np.array([137, 90, 65.0])
HAIR = np.array([22, 18, 17.0])
LIPS = {'male': np.array([122, 66, 56.0]), 'female': np.array([134, 64, 58.0])}
DARK = np.array([84, 50, 38.0])
MOUTH = np.array([58, 26, 24.0])


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(points, scale, seed):
    field = ndi.gaussian_filter(np.random.default_rng(seed).normal(size=(48, 48, 48)), 1, mode='wrap')
    return ndi.map_coordinates(field / field.std(), (points / np.asarray(scale)).T % 48, order=1, mode='grid-wrap')


def top(sex):
    points, quads, groups = person(sex), base()[2], base()[4]
    return points[np.unique(quads[groups == 'body']), 2].max()


def eye(sex, side):
    points, faces, _ = smooth_mesh(person(sex), f'helper-{side}-eye', 2)
    middle = points.mean(0)
    ray = points - middle
    angle = np.degrees(np.arctan2(np.hypot(ray[:, 0], ray[:, 2]), -ray[:, 1]))
    streak = 0.5 + 0.5 * np.sin(np.arctan2(ray[:, 2], ray[:, 0]) * 23)
    color = np.tile([214.0, 206, 197], (len(points), 1))
    iris = angle < 29
    color[iris] = (np.array([[58, 33, 19.0]]) + streak[:, None] * [[30, 17, 8]])[iris]
    color[(angle > 25) & iris] = (28, 18, 13)
    color[angle < 11] = (7, 6, 6)
    return points, split(faces), color


def lashes(sex):
    points, quads, groups = person(sex), base()[2], base()[4]
    skin = cKDTree(points[np.unique(quads[groups == 'body'])])
    out = []
    for side in 'lr':
        ball = points[np.unique(quads[groups == f'helper-{side}-eye'])].mean(0)
        for row in (1, 2):
            q = quads[groups == f'helper-{side}-eyelashes-{row}']
            ids = np.unique(q)
            edge = np.sort(np.stack([q, np.roll(q, -1, 1)], 2).reshape(-1, 2), 1)
            edge = np.unique(edge, axis=0)
            far = dict(zip(ids.tolist(), np.linalg.norm(points[ids] - ball, axis=1)))
            close = dict(zip(ids.tolist(), skin.query(points[ids])[0]))
            upper = points[ids, 2].mean() > ball[2]
            roots = [i for i in ids if close[i] < 0.9]
            for a in roots:
                tips = [b for e in edge for a_, b in (e, e[::-1]) if a_ == a and close[b] > close[a] + 0.8]
                for b in tips:
                    out.append((points[a], points[b], upper))
    return out


def strands(paths, widths, thickness=0.6, sides=5):
    points, faces, n = [], [], 0
    turn = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    for path, normal, width in zip(*paths, widths):
        along = np.gradient(path, axis=0)
        along /= np.maximum(1e-9, np.linalg.norm(along, axis=1))[:, None]
        across = np.cross(along, normal)
        across /= np.maximum(1e-9, np.linalg.norm(across, axis=1))[:, None]
        lift = np.cross(across, along)
        ring = path[:, None] + width[:, None, None] * (np.cos(turn)[None, :, None] * across[:, None] + thickness * np.sin(turn)[None, :, None] * lift[:, None])
        m = len(path)
        points.append(ring.reshape(-1, 3))
        i, j = np.meshgrid(np.arange(m - 1), np.arange(sides), indexing='ij')
        a, b = i * sides + j, i * sides + (j + 1) % sides
        faces.append(n + np.concatenate([np.stack([a, b, a + sides], -1).reshape(-1, 3), np.stack([b, b + sides, a + sides], -1).reshape(-1, 3)]))
        n += m * sides
    return np.concatenate(points), np.concatenate(faces)


def eyelashes(sex):
    paths, normals, widths = [], [], []
    rng = np.random.default_rng(3)
    size = 1.0 if sex == 'female' else 0.7
    pairs = lashes(sex)
    roots = np.array([p[0] for p in pairs])
    for i, (a, b, upper) in enumerate(pairs):
        near = np.argsort(np.linalg.norm(roots - a, axis=1))[1:3]
        for j in [None, *near]:
            for t in ((0,) if j is None else (0.25, 0.5)):
                root = a if j is None else a + t * (pairs[j][0] - a)
                tip = b if j is None else b + t * (pairs[j][1] - b)
                reach = (tip - root) * size * (0.75 if upper else 0.5) * rng.uniform(0.8, 1.1)
                s = np.linspace(0, 1, 5)[:, None]
                path = root + s * reach + (s ** 2) * [0, 0, 0.18 * np.linalg.norm(reach) * (1 if upper else -1)]
                paths.append(path)
                normals.append(np.tile([0, -0.3, 1.0], (5, 1)))
                widths.append(0.17 * (1 - 0.85 * s[:, 0]))
    return strands((paths, normals), widths, 1.0, 3)


def scalp(sex, points):
    z = top(sex) - points[:, 2]
    middle = person(sex)[np.unique(base()[2][base()[4] == 'helper-l-eye'])]
    ear = middle[:, 1].mean() + 88
    turn = np.degrees(np.arctan2(np.abs(points[:, 0]), -(points[:, 1] - ear)))
    if sex == 'female':
        line = np.interp(turn, [0, 14, 30, 46, 58, 68, 78, 92, 105, 180], [48, 49, 52, 62, 84, 100, 108, 122, 150, 172])
    else:
        line = np.interp(turn, [0, 14, 30, 42, 52, 64, 74, 86, 100, 120, 180], [44, 45, 48, 54, 72, 90, 118, 118, 128, 160, 168])
    return line - z


def head_field(sex, corner, shape):
    import solids
    points, quads, groups = person(sex), base()[2], base()[4]
    small, faces, _ = smooth_mesh(points, 'body', 1)
    keep = (solids.LOW, solids.STEP, solids.SHAPE)
    solids.LOW, solids.STEP, solids.SHAPE = corner, np.full(3, 2.0), tuple(int(n) for n in shape)
    try:
        first, mask = solids.solid(small[split(faces)])
    finally:
        solids.LOW, solids.STEP, solids.SHAPE = keep
    grid = np.zeros(shape, bool)
    grid[tuple(slice(a, a + n) for a, n in zip(first, mask.shape))] = mask
    for k in range(shape[2]):
        grid[:, :, k] = ndi.binary_fill_holes(grid[:, :, k])
    wide = np.pad(grid, 24, mode='edge')
    hull = ndi.distance_transform_edt(ndi.distance_transform_edt(~wide) <= 20) > 20
    hull = (hull[24:-24, 24:-24, 24:-24] | grid)
    distance = lambda m: 2 * (ndi.distance_transform_edt(~m) - ndi.distance_transform_edt(m))
    return ndi.gaussian_filter(distance(hull), 1.5), ndi.gaussian_filter(distance(grid), 0.7)


def long_hair(sex, locks=430):
    peak = top(sex)
    corner, shape = np.array([-150.0, -260, peak - 420]), np.array([150, 160, 226])
    hull, close = head_field(sex, corner, shape)
    slope = np.stack(np.gradient(hull, 2.0))
    near = np.stack(np.gradient(close, 2.0))
    at = lambda f, p: ndi.map_coordinates(f, ((p - corner) / 2 - 0.5).T, order=1, mode='nearest')
    rng = np.random.default_rng(8)
    skin, _, _ = smooth_mesh(person(sex), 'body', 1)
    inside = skin[(scalp(sex, skin) > 2) & (skin[:, 2] > peak - 175)]
    middle = np.array([0, inside[:, 1].mean(), 0])
    chosen = [inside[np.argmin(inside[:, 1])]]
    gap = np.linalg.norm(inside - chosen[0], axis=1)
    while len(chosen) < locks:
        i = gap.argmax()
        chosen.append(inside[i])
        gap = np.minimum(gap, np.linalg.norm(inside - inside[i], axis=1))
    p = np.array(chosen)
    line = inside[np.abs(inside[:, 0]) < 3]
    back = np.linspace(line[:, 1].min(), middle[1] + 78, 34)
    parting = np.array([line[np.argmin(np.abs(line[:, 1] - b))] for b in back])
    p = np.concatenate([p[np.abs(p[:, 0]) > 9], parting * [0, 1, 1] + [1.2, 0, 0], parting * [0, 1, 1] - [1.2, 0, 0]])
    side = np.where(np.abs(p[:, 0]) < 1.5, rng.choice([-1, 1], len(p)), np.sign(p[:, 0]))
    p[:, 0] = np.where(np.abs(p[:, 0]) < 1, side, p[:, 0])
    start = p.copy()
    face_edge = p[:, 1].min()
    layer = rng.uniform(0, 1, len(p))
    phase, wave = rng.uniform(0, 2 * np.pi, len(p)), rng.uniform(0.6, 1.4, len(p))
    end = peak - rng.uniform(330, 385, len(p))
    path, normal = [], []
    v = np.zeros_like(p)
    for s in range(192):
        drop = peak - p[:, 2]
        high = 1 - smoothstep(40, 110, drop)
        front = 1 - smoothstep(middle[1] - 30, middle[1] + 5, p[:, 1])
        pull = np.stack([side * (0.15 + 1.6 * high), 0.30 + 0.32 * front * smoothstep(20, 70, drop) + 0.25 * front, -0.55 - 1.2 * smoothstep(20, 120, drop)], 1)
        fall = smoothstep(150, 230, drop)
        pull[:, 0] -= fall * side * (0.10 + 0.8 * smoothstep(60, 95, np.abs(p[:, 0])))
        pull[:, 1] *= 1 - 0.75 * fall
        n = np.stack([at(g, p) for g in slope], 1)
        n /= np.maximum(1e-6, np.linalg.norm(n, axis=1))[:, None]
        step = pull - np.minimum(0, (pull * n).sum(1))[:, None] * n - np.maximum(0, (pull * n).sum(1) * (1 - fall))[:, None] * n
        step /= np.maximum(1e-6, np.linalg.norm(step, axis=1))[:, None]
        v = 0.6 * v + 0.4 * step
        q = p + 2.3 * v
        goal = 2.0 + (5 + 11 * layer) * smoothstep(0, 45, s * 2.3)
        off = goal - at(hull, q)
        q = q + 0.35 * np.clip(off, -3, 6)[:, None] * n
        low = 2.0 - at(close, q)
        m = np.stack([at(g, q) for g in near], 1)
        q += np.maximum(0, low)[:, None] * m
        p = np.where((p[:, 2] > end)[:, None], q, p)
        path.append(p.copy())
        normal.append(n)
    path, normal = np.array(path).transpose(1, 0, 2), np.array(normal).transpose(1, 0, 2)
    paths, normals, widths = [], [], []
    for i in range(len(path)):
        moving = np.r_[True, np.linalg.norm(np.diff(path[i], axis=0), axis=1) > 1e-6]
        line, up = path[i][moving], normal[i][moving]
        line = np.concatenate([start[i][None], line])
        up = np.concatenate([up[:1], up])
        t = np.linspace(0, len(line) - 1, 26)
        take = lambda a: np.stack([np.interp(t, np.arange(len(a)), a[:, k]) for k in range(3)], 1)
        line, up = take(ndi.gaussian_filter1d(line, 3, axis=0, mode='nearest')), take(ndi.gaussian_filter1d(up, 3, axis=0, mode='nearest'))
        along = np.linspace(0, 1, 26)
        length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
        across = np.cross(np.gradient(line, axis=0), up)
        across /= np.maximum(1e-6, np.linalg.norm(across, axis=1))[:, None]
        sway = 3.2 * wave[i] * np.sin(length / 34 + 0.5 * phase[i]) * smoothstep(60, 220, length)
        line = line + sway[:, None] * across
        paths.append(line)
        normals.append(up)
        widths.append(np.interp(along, [0, 0.12, 0.6, 0.9, 1], [3.4, 5.6, 6.6, 4.4, 0.6]) * (0.8 + 0.5 * layer[i]))
    return strands((paths, normals), widths, 0.42, 5)


def hair(sex, warp):
    from parts import named, raw, weld
    brows, brow_faces = weld(warp(raw(named('set of eyebrows')[0]).reshape(-1, 3)).reshape(-1, 3, 3))
    if sex == 'female':
        for side in (1, -1):
            at = brows[:, 0] * side > 0
            x = np.abs(brows[at, 0])
            fit = np.polyval(np.polyfit(x, brows[at, 2], 2), x)
            arch = 2.6 * np.exp(-((x - np.quantile(x, 0.7)) / 9) ** 2)
            brows[at, 2] = fit + 0.85 * (brows[at, 2] - fit) + arch
        main, main_faces = long_hair(sex)
    else:
        main, main_faces = weld(warp(raw(named('set of head hairs')[0]).reshape(-1, 3)).reshape(-1, 3, 3))
    lash, lash_faces = eyelashes(sex)
    small = np.concatenate([brows, lash]), np.concatenate([brow_faces, lash_faces + len(brows)])
    return (main, main_faces), small


def paint(sex, points, uv):
    color = SKIN * (1 + 0.02 * noise(points, (8, 8, 8), 11) + 0.012 * noise(points, (1.4, 1.4, 1.4), 12))[:, None]
    blend = lambda amount, goal: color + amount[:, None] * (goal - color)
    eyes = person(sex)[np.unique(base()[2][base()[4] == 'helper-l-eye'])].mean(0)
    x, y, z = np.abs(points[:, 0]), points[:, 1], points[:, 2]
    blush = 0.16 * np.exp(-((x - 40) / 14) ** 2 - ((z - eyes[2] + 28) / 12) ** 2) * (y < eyes[1] + 40)
    color = blend(blush, np.array([152, 80, 62.0]))
    rough = scalp(sex, points) + 2.5 * noise(points, (2.5, 2.5, 5), 17)
    color = blend(0.93 * smoothstep(-2, 9, rough) * (points[:, 2] > top(sex) - 190) * (sample('ears', uv) < 0.3), HAIR * 1.2)
    color = blend(smoothstep(0.25, 0.75, sample('lips', uv)), LIPS[sex])
    color = blend(smoothstep(0.4, 0.9, sample('inside-mouth', uv)), MOUTH)
    color = blend(0.8 * smoothstep(0.1, 0.8, sample('aureolae', uv)), DARK)
    color = blend(0.55 * smoothstep(0.2, 0.9, sample('genitals', uv)), DARK)
    return np.clip(color, 0, 255)
