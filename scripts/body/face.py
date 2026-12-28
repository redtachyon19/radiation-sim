import numpy as np
from scipy import ndimage as ndi
from skimage import measure

import solids
from parts import CACHE, SEX, raw, source_parts, weld

STEP = 0.6
LOW = np.array([-112.0, -222.0, 1384.0])
SHAPE = (374, 440, 484)

EYE = (28.5, -157.0, 1527.5)
SKIN = np.array([137, 90, 65.0])
HAIR = np.array([22, 18, 17.0])
LIPS = np.array([122, 66, 56.0])


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(points, scale, seed):
    field = ndi.gaussian_filter(np.random.default_rng(seed).normal(size=(48, 48, 48)), 1, mode='wrap')
    return ndi.map_coordinates(field / field.std(), (points / np.asarray(scale)).T % 48, order=1, mode='grid-wrap')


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
    layers = {name: fine_solid(raw(file)) for file, name, _ in source_parts()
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
    return skin


def surface(field, level):
    points, faces, _, _ = measure.marching_cubes(field, level)
    return LOW + (points + 0.5) * STEP, faces[:, ::-1]


def outer(corners, mask):
    middle = corners.mean(1)
    normal = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    normal /= np.maximum(np.linalg.norm(normal, axis=1), 1e-12)[:, None]
    seen = np.zeros(len(corners), bool)
    for side in (1.6, -1.6):
        cell = np.floor((middle + side * normal - LOW) / STEP).astype(int)
        cell[:, 2] = cell[:, 2].clip(0)
        inside = ((cell >= 0) & (cell < SHAPE)).all(1)
        seen[~inside] = True
        seen[inside] |= ~mask[tuple(cell[inside].T)]
    return corners[seen]


def paint_skin(points):
    x, y, z = np.abs(points[:, 0]), points[:, 1], points[:, 2]
    color = np.tile(SKIN, (len(points), 1))
    color *= (1 + 0.025 * noise(points, (6, 6, 6), 11) + 0.015 * noise(points, (1.2, 1.2, 1.2), 12))[:, None]
    front = y < -120
    blush = 0.15 * np.exp(-((x - 40) / 13) ** 2 - ((z - 1500) / 11) ** 2) * front
    color += blush[:, None] * (np.array([152, 80, 62.0]) - color)
    return np.clip(color, 0, 255)


def paint_eyes(points):
    ray = points - np.stack([np.sign(points[:, 0]) * EYE[0], np.full(len(points), EYE[1]), np.full(len(points), EYE[2])], 1)
    r = np.degrees(np.arctan2(np.hypot(ray[:, 0], ray[:, 2]), -ray[:, 1]))
    streak = 0.5 + 0.5 * np.sin(np.arctan2(ray[:, 2], ray[:, 0]) * 23)
    color = np.tile([226.0, 218, 208], (len(points), 1))
    iris = r < 23
    color[iris] = (np.array([[62, 36, 20.0]]) + streak[:, None] * [[34, 20, 9]])[iris]
    color[(r >= 20.5) & iris] = (30, 19, 14)
    color[r < 9.5] = (7, 6, 6)
    return color


if __name__ == '__main__':
    mask = head_mask()
    source = {}
    for file, name, _ in source_parts():
        if name in ('skin', 'ear', 'eyeball', 'labial part of mouth', 'set of head hairs', 'set of eyebrows'):
            corners = raw(file)
            source[name] = corners[(corners[:, :, 2] > 1397).any(1)]
    source['skin'] = outer(source['skin'], mask)
    ears = source['ear']
    source['ear'] = ears[(np.abs(ears[:, :, 0]) > 58).all(1)]
    solid, solid_faces = surface(ndi.gaussian_filter(mask.astype(np.float32), 1.0), 0.5)
    out = dict(solid=solid, solidFaces=solid_faces)
    for name, parts in dict(skin=['skin', 'ear'], lips=['labial part of mouth'], hair=['set of head hairs', 'set of eyebrows'], eyes=['eyeball']).items():
        out[name], out[name + 'Faces'] = weld(np.concatenate([source[p] for p in parts]))
    out['eyesColors'] = paint_eyes(out['eyes'])
    if SEX == 'female':
        import female
        brows, brow_faces = weld(source['set of eyebrows'])
        brows[:, 2] = 1549 + 0.9 * (brows[:, 2] - 1549) + 1.2
        brows[:, 1] -= 1.3
        hair, hair_faces = female.hair_shape(mask, LOW, STEP, noise)
        for name in ('solid', 'skin', 'lips', 'eyes'):
            out[name] = female.features(out[name])
        out['hair'] = np.concatenate([hair, female.features(brows)])
        out['hairFaces'] = np.concatenate([hair_faces, brow_faces + len(hair)])
        out['lipsColors'] = np.tile([140.0, 62, 58], (len(out['lips']), 1))
        for name in ('solid', 'skin', 'lips', 'eyes', 'hair'):
            out[name] = female.warp(out[name], 'skin')
    else:
        out['lipsColors'] = np.tile(LIPS, (len(out['lips']), 1))
    np.savez(CACHE / 'head.npz', **out)
    print({name: len(value) for name, value in out.items()})
