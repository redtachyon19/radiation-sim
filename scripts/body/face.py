import numpy as np
from scipy import ndimage as ndi
from skimage import measure

import solids
from parts import CACHE, load_parts, triangles

STEP = 0.6
LOW = np.array([-112.0, -222.0, 1384.0])
SHAPE = (374, 440, 484)

MOVES = [
    ((0, -176, 1532), (7, 14, 11), (0, -4.6, 0)),
    ((0, -186, 1514), (6, 14, 11), (0, -3.6, 0)),
    ((0, -202, 1492), (8, 10, 8), (0, -2.6, -1.8)),
    ((14, -186, 1487), (6, 9, 7), (-1.6, -0.4, 0.3)),
    ((9, -181, 1514), (5, 10, 12), (-1.6, 1.0, 0)),
    ((16, -172, 1534), (6, 12, 8), (0, 2.6, 0)),
    ((29, -178, 1553), (17, 12, 6), (0, -2.8, -1.4)),
    ((30, -174, 1542), (13, 10, 4.5), (0, 1.8, 0)),
    ((30, -174, 1512), (14, 10, 6), (0, 1.2, 0)),
    ((52, -145, 1512), (13, 22, 13), (-3.2, 1.0, 0)),
    ((0, -194, 1474), (17, 9, 4.5), (0, -1.4, 1.2)),
    ((0, -192, 1463), (15, 9, 4.5), (0, -2.4, -1.0)),
    ((0, -184, 1455), (14, 8, 4), (0, 1.8, 0)),
    ((0, -184, 1436), (15, 14, 9), (0, -4.2, -2.5)),
    ((44, -120, 1450), (14, 24, 13), (2.6, -1.0, -1.2)),
    ((36, -160, 1470), (12, 16, 14), (-2.0, 1.4, 0)),
]
EYE = (28.5, -158.5, 1527.5)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(points, scale, seed):
    field = ndi.gaussian_filter(np.random.default_rng(seed).normal(size=(48, 48, 48)), 1, mode='wrap')
    return ndi.map_coordinates(field / field.std(), (points / np.asarray(scale)).T % 48, order=1, mode='grid-wrap')


def move(points):
    out = points.copy()
    for center, spread, shift in MOVES:
        for side in ((1,) if center[0] == 0 else (1, -1)):
            c, s = np.array(center, float), np.array(shift, float)
            c[0] *= side
            s[0] *= side
            out += np.exp(-0.5 * (((points - c) / spread) ** 2).sum(1))[:, None] * s
    return out


def coordinates():
    return np.ogrid[tuple(slice(0, n) for n in SHAPE)]


def fine_solid(corners):
    keep = (solids.LOW, solids.STEP, solids.SHAPE)
    solids.LOW, solids.STEP, solids.SHAPE = LOW, np.full(3, STEP), SHAPE
    try:
        first, mask = solids.solid(corners)
    finally:
        solids.LOW, solids.STEP, solids.SHAPE = keep
    out = np.zeros(SHAPE, bool)
    out[tuple(slice(a, a + n) for a, n in zip(first, mask.shape))] = mask
    return out


def head_mask():
    layers = {name: fine_solid(triangles(file)) for file, name, _ in load_parts()
              if name in ('skin', 'ear', 'eyeball', 'labial part of mouth')}
    skin = layers['skin'] | layers['eyeball'] | layers['labial part of mouth']
    skin = ndi.binary_closing(np.pad(skin, 4), iterations=3)[4:-4, 4:-4, 4:-4]
    skin[:, :, 0] = ndi.binary_fill_holes(skin[:, :, 0])
    skin = ndi.binary_fill_holes(skin)
    for k in range(SHAPE[2]):
        skin[:, :, k] = ndi.binary_fill_holes(skin[:, :, k])
    x, y, z = (LOW[i] + (g + 0.5) * STEP for i, g in enumerate(coordinates()))
    ears = layers['ear'] & (np.abs(x) > 60)
    skin |= ears
    for side in (1, -1):
        u, w = side * x - EYE[0], z - EYE[2]
        ball = (side * x - EYE[0]) ** 2 + (y - EYE[1]) ** 2 + (z - EYE[2]) ** 2
        t = np.clip((u + 14.5) / 29, 0, 1)
        arch = np.sin(np.pi * t ** 0.85)
        tilt = 0.05 * u
        opening = (w < tilt + 5.3 * arch - 0.6) & (w > tilt - 4.0 * arch - 0.6) & (np.abs(u) < 14.5) & (y < EYE[1])
        skin |= (ball < 17.2 ** 2) & (y < EYE[1] + 4)
        skin &= ~((ball < 15.6 ** 2) | (opening & (ball < 34 ** 2)))
    return skin


def surface(field, level):
    points, faces, _, _ = measure.marching_cubes(field, level)
    return LOW + (points + 0.5) * STEP, faces[:, ::-1]


def hairline(points):
    turn = np.degrees(np.arctan2(np.abs(points[:, 0]), -(points[:, 1] + 88)))
    knots = [0, 18, 38, 50, 56, 61, 69, 73, 100, 112, 130, 180]
    level = [1604, 1604, 1609, 1594, 1568, 1522, 1514, 1552, 1553, 1528, 1490, 1466]
    return np.interp(turn, knots, level), turn


def hair_surface(mask):
    outside = ndi.gaussian_filter(ndi.distance_transform_edt(~mask) * STEP, 1.2)
    near = np.argwhere(outside < 26)
    points = LOW + (near + 0.5) * STEP
    line, turn = hairline(points)
    above = points[:, 2] - line
    top = smoothstep(1575, 1622, points[:, 2])
    length = 3.0 + 11.5 * top + 4.5 * top * np.clip(np.cos(np.radians(turn)), 0, 1)
    edge = smoothstep(-1, 10 + 12 * top, above + 1.5 * noise(points, (1.6, 1.6, 3), 5))
    swirl = points + 5 * np.stack([noise(points, (14, 14, 14), s) for s in (1, 2, 3)], 1)
    across = swirl[:, 0] * 0.92 + swirl[:, 1] * 0.38
    strands = 0.55 * np.sin(across / 1.15) + 0.45 * np.sin(across / 2.7 + 1.3) + 0.35 * noise(swirl, (1.5, 9, 7), 7)
    thickness = length * edge * (0.86 + 0.13 * strands * top) + 0.5 * strands * edge * (1 - top)
    field = np.full(SHAPE, -4.0, np.float32)
    ears = (np.abs(points[:, 0]) > 66) & (points[:, 2] < 1546) & (points[:, 1] > -112) & (points[:, 1] < -78)
    field[tuple(near.T)] = np.where((above > -1) & ~ears, thickness - outside[tuple(near.T)], -4).clip(-4, 4)
    field[mask & (ndi.distance_transform_edt(mask) * STEP < 3)] = 0.6
    line_grid = np.full(SHAPE, False)
    line_grid[tuple(near.T)] = above > -1
    field = ndi.gaussian_filter(field, 0.7)
    points, faces = surface(field, 0.0)
    keep = (points[:, 2] > hairline(points)[0] - 1.2)
    faces = faces[keep[faces].all(1)]
    used, index = np.unique(faces, return_inverse=True)
    return points[used], index.reshape(-1, 3)


SKIN = np.array([137, 90, 65.0])
HAIR = np.array([27, 20, 18.0])


def paint_skin(points):
    x, y, z = np.abs(points[:, 0]), points[:, 1], points[:, 2]
    color = np.tile(SKIN, (len(points), 1))
    color *= (1 + 0.025 * noise(points, (6, 6, 6), 11) + 0.015 * noise(points, (1.2, 1.2, 1.2), 12))[:, None]
    front = y < -120

    def mix(amount, target):
        color[:] += np.clip(amount, 0, 1)[:, None] * (np.asarray(target, float) - color)

    mix(0.20 * np.exp(-((x - 40) / 13) ** 2 - ((z - 1500) / 11) ** 2) * front, (152, 80, 62))
    mix(0.16 * np.exp(-(x / 9) ** 2 - ((z - 1488) / 9) ** 2) * front, (150, 80, 60))
    socket = np.exp(-((x - 28) / 17) ** 2 - ((z - 1527) / 9) ** 2) * front
    mix(0.32 * socket, (92, 56, 42))
    upper = 1470.5 + 4.6 * np.clip(1 - (x / 25) ** 2, 0, 1) - 1.4 * np.exp(-(x / 3.2) ** 2)
    lower = 1467 - 9.6 * np.sqrt(np.clip(1 - (x / 23) ** 2, 0, 1))
    lips = smoothstep(0, 1.4, upper - z) * smoothstep(0, 1.6, z - lower) * (x < 25) * (y < -165)
    grain = 0.86 + 0.09 * noise(points, (0.6, 0.6, 1.2), 13)
    cheek = 1490 - 0.52 * np.clip(x - 24, 0, 60) + 1.0 * np.clip(x - 52, 0, 40)
    jaw = smoothstep(-3, 9, cheek - z) * smoothstep(-5, 7, z - 1421 - 0.36 * (y + 176).clip(0))
    side = smoothstep(-100, -112, y)
    sideburn = smoothstep(-107, -111, y) * smoothstep(-127, -119, y) * (x > 54) * (z > 1450) * (z < 1530)
    under_nose = smoothstep(1484, 1479, z) * (x < 27)
    patch = 1 - 0.75 * np.exp(-((x - 13) / 6) ** 2 - ((z - 1455) / 5) ** 2)
    beard = np.maximum(jaw * side * np.maximum(smoothstep(22, 30, x), under_nose), sideburn) * patch
    mix(0.80 * beard * grain, HAIR + 10)
    line, turn = hairline(points)
    mix(0.75 * smoothstep(-9, 3, z - line) * (z > 1464) * ((turn > 100) | (turn < 71)) * (turn > 45), HAIR + 6)
    mix(lips, (116, 64, 56))
    mix(0.5 * lips * np.exp(-((z - 1467.6) / 0.9) ** 2), (60, 26, 24))
    t = np.clip((x - 9) / 41, 0, 1)
    middle = 1547.5 + 7.5 * np.sin(np.pi * np.clip(t * 0.78 + 0.03, 0, 1)) - 3.5 * t ** 3
    half = 3.9 * (1 - t) ** 0.35 * (0.75 + 0.5 * smoothstep(0, 0.25, t))
    brow = smoothstep(1.2, -0.8, np.abs(z - middle) - half) * smoothstep(7.5, 11, x) * smoothstep(52, 46, x) * front
    mix(0.9 * brow * (0.94 + 0.07 * noise(points, (1.6, 1.6, 0.6), 17)), HAIR)
    u, w = x - EYE[0], z - EYE[2]
    s = np.clip((u + 14.5) / 29, 0, 1)
    lid = 0.05 * u + 5.3 * np.sin(np.pi * s ** 0.85) - 0.6
    mix(0.85 * np.exp(-((w - lid - 0.5) / 0.8) ** 2) * (np.abs(u) < 15) * (y < -160), (22, 14, 13))
    return np.clip(color, 0, 255)


def eyeballs():
    parts = []
    for side in (1, -1):
        a, b = np.meshgrid(np.linspace(0, np.pi, 49), np.linspace(0, 2 * np.pi, 97), indexing='ij')
        ball = np.stack([np.sin(a) * np.cos(b), -np.cos(a), np.sin(a) * np.sin(b)], -1).reshape(-1, 3)
        index = np.arange(ball.shape[0]).reshape(a.shape)
        quads = np.stack([index[:-1, :-1], index[1:, :-1], index[1:, 1:], index[:-1, 1:]], -1).reshape(-1, 4)
        turn = np.radians(np.degrees(a).reshape(-1))
        color = np.tile([226.0, 218, 208], (len(ball), 1))
        r = np.degrees(turn)
        ray = 0.5 + 0.5 * np.sin(b.reshape(-1) * 23)
        color[r < 26.5] = (np.array([[62, 36, 20.0]]) + ray[:, None] * [[34, 20, 9]])[r < 26.5]
        color[(r >= 23.5) & (r < 27)] = (30, 19, 14)
        color[r < 10.5] = (7, 6, 6)
        center = np.array([side * EYE[0], EYE[1], EYE[2]])
        parts.append((center + 15.5 * ball, np.concatenate([quads[:, :3], quads[:, [0, 2, 3]]]), color))
    offset = len(parts[0][0])
    return np.concatenate([p[0] for p in parts]), np.concatenate([parts[0][1], parts[1][1] + offset]), np.concatenate([p[2] for p in parts])


if __name__ == '__main__':
    mask = head_mask()
    points, faces = surface(ndi.gaussian_filter(mask.astype(np.float32), 1.5), 0.5)
    moved = move(points)
    solids_mask = fine_solid(moved[faces])
    solids_mask[:, :, 0] = mask[:, :, 0]
    skin = paint_skin(moved)
    hair, hair_faces = hair_surface(solids_mask | (ndi.binary_fill_holes(solids_mask)))
    shade = 0.8 + 0.25 * noise(hair, (1.3, 7, 6), 21)
    eyes, eye_faces, eye_colors = eyeballs()
    np.savez(CACHE / 'head.npz', skin=moved, skinFaces=faces, skinColors=skin, hair=hair, hairFaces=hair_faces,
             hairColors=np.clip(HAIR * shade[:, None] * 1.15, 0, 255), eyes=eyes, eyesFaces=eye_faces, eyesColors=eye_colors)
    print(len(faces), len(hair_faces))
