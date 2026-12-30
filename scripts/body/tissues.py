import json
import pickle
from functools import lru_cache
from multiprocessing import get_context

import numpy as np
from scipy import ndimage as ndi

from fit import fill
from parts import CACHE, SEX
from place import eyeball, skin, warp
from solids import LOW, SHAPE, STEP, solid

ORGANS = ['skin', 'fat', 'muscle', 'skull', 'spine', 'ribs', 'pelvis', 'femurs', 'legs', 'arms', 'brain', 'brainstem', 'csf', 'eyes', 'cord',
          'airway', 'esophagus', 'lungs', 'heart', 'liver', 'gallbladder', 'stomach', 'spleen', 'pancreas', 'kidneys', 'glands', 'bowel',
          'bladder', 'rectum', 'prostate', 'testes', 'reproductive', 'arteries', 'veins', 'tumor', 'uterus', 'cervix', 'ovaries', 'vagina', 'breasts', 'cartilage',
          'thyroid', 'salivary', 'tongue', 'throat', 'nerves', 'ligaments', 'lymph', 'linings']
MATERIALS = ['air', 'lung', 'fat', 'water', 'soft', 'muscle', 'brain', 'blood', 'liver', 'cartilage', 'spongiosa', 'bone', 'titanium', 'skin', 'marrow']
ORGAN = {name: i + 1 for i, name in enumerate(ORGANS)}
MATERIAL = {name: i for i, name in enumerate(MATERIALS)}

PAINT = [
    ('glandular', 'breasts', 'soft'), ('linings', 'linings', 'fat'), ('folds', 'uterus', 'soft'),
    ('tendons', 'muscle', 'soft'), ('muscle', 'muscle', 'muscle'), ('ligaments', 'ligaments', 'soft'), ('throat', 'throat', 'muscle'), ('tongue', 'tongue', 'muscle'),
    ('salivary', 'salivary', 'soft'), ('thyroid', 'thyroid', 'soft'), ('nerves', 'nerves', 'soft'), ('lymph', 'lymph', 'soft'), ('glands', 'glands', 'soft'), ('gums', 'skull', 'soft'),
    ('lungs', 'lungs', 'lung'), ('liver', 'liver', 'liver'), ('gallbladder', 'gallbladder', 'water'), ('spleen', 'spleen', 'liver'),
    ('pancreas', 'pancreas', 'soft'), ('kidneys', 'kidneys', 'muscle'), ('ureters', 'kidneys', 'soft'), ('bowel', 'bowel', 'soft'), ('ducts', 'gallbladder', 'water'),
    ('stomach', 'stomach', 'water'), ('esophagus', 'esophagus', 'soft'), ('bladder', 'bladder', 'water'), ('rectum', 'rectum', 'soft'),
    ('reproductive', 'reproductive', 'soft'), ('testes', 'testes', 'soft'), ('prostate', 'prostate', 'soft'), ('urethra', 'reproductive' if SEX == 'male' else 'bladder', 'soft'),
    ('uterus', 'uterus', 'muscle'), ('cavity', 'uterus', 'soft'), ('cervix', 'cervix', 'soft'), ('vagina', 'vagina', 'soft'), ('tubes', 'ovaries', 'soft'), ('ovaries', 'ovaries', 'soft'),
    ('heart', 'heart', 'muscle'), ('arteries', 'arteries', 'blood'), ('veins', 'veins', 'blood'), ('bronchi', 'airway', 'air'),
    ('trachea', 'airway', 'air'), ('larynx', 'cartilage', 'cartilage'), ('cartilage', 'cartilage', 'cartilage'), ('discs', 'spine', 'cartilage'),
    ('ribs', 'ribs', 'bone'), ('spine', 'spine', 'bone'), ('pelvis', 'pelvis', 'bone'), ('arms', 'arms', 'bone'), ('legs', 'legs', 'bone'),
    ('femurs', 'femurs', 'bone'), ('eyes', 'eyes', 'water'), ('eye parts', 'eyes', 'water'), ('brain', 'brain', 'brain'), ('brainstem', 'brainstem', 'brain'),
    ('ventricles', 'csf', 'water'), ('skull', 'skull', 'bone'), ('nose', 'cartilage', 'cartilage'), ('teeth', 'skull', 'bone'), ('ear parts', 'eyes', 'water'),
]
LONG = ('femur', 'humerus', 'tibia', 'fibula', 'radius', 'ulna', 'metacarpal', 'metatarsal')
BONES = {'skull': 2.0, 'ribs': 1.5, 'spine': 1.0, 'pelvis': 1.5, 'arms': 1.5, 'legs': 1.5, 'femurs': 1.5}
UPPER_ARM = ('humerus', 'biceps brachii', 'triceps brachii', 'brachialis', 'coracobrachialis', 'deltoid')
# The height at which her spinal cord ends, between the first and the second bone of the lower back. Below it only nerves hang in the canal.
CORD_END = 1040.0
SEALED = {'muscle': 'muscle', 'lungs': 'lung', 'liver': 'liver', 'heart': 'muscle', 'brain': 'brain', 'bowel': 'soft', 'stomach': 'soft'}

# The workers read the arrays below from the parent, so they have to be forked.
Pool = get_context('fork').Pool
organ = None
material = None
arm = None
pouch = None


def unpack(part):
    _, name, kind, first, shape, bits = part
    box = tuple(slice(a, a + n) for a, n in zip(first, shape))
    return name, kind, box, np.unpackbits(bits, count=int(np.prod(shape))).reshape(shape).astype(bool)


def depth(mask):
    padded = np.pad(mask, 1)
    return ndi.distance_transform_edt(padded, STEP)[1:-1, 1:-1, 1:-1]


def height(k):
    return LOW[2] + (k + 0.5) * STEP[2]


def layer(z):
    return int((z - LOW[2]) / STEP[2])


@lru_cache
def back_map():
    from place import warp
    xs, ys = np.arange(0, SHAPE[0] + 8, 8.0), np.arange(0, SHAPE[1] + 8, 8.0)
    ks = np.arange(0, SHAPE[2] + 4, 4.0)
    grid = np.stack(np.meshgrid(xs, ys, ks, indexing='ij'), -1)
    points = warp().back((LOW + (grid + 0.5) * STEP).reshape(-1, 3))
    return points.reshape(*grid.shape).astype(np.float32)


@lru_cache(4)
def source_place(k):
    found = back_map()
    i = min(int(k // 4), found.shape[2] - 2)
    t = k / 4 - i
    flat = (1 - t) * found[:, :, i] + t * found[:, :, i + 1]
    at = np.meshgrid(np.arange(SHAPE[0]) / 8, np.arange(SHAPE[1]) / 8, indexing='ij')
    x, y = (ndi.map_coordinates(flat[..., c], at, order=1) for c in (0, 1))
    return x, y, float(flat[flat.shape[0] // 2, int((-85 - LOW[1]) / 8), 2])


def source_layer(z):
    return next(k for k in range(SHAPE[2]) if source_place(k)[2] + STEP[2] / 2 > z)


def closing(mask, radius):
    reach = int(radius) + 1
    grown = ndi.distance_transform_edt(~np.pad(mask, reach)) <= radius
    return (ndi.distance_transform_edt(np.pad(grown, 1)) > radius)[1 + reach:-1 - reach, 1 + reach:-1 - reach]


def bone_interior(name, kind, mask):
    d = depth(mask)
    fill = np.full(mask.shape, MATERIAL['spongiosa'], np.uint8)
    limit = np.full(mask.shape[2], BONES[kind])
    if any(word in name for word in LONG):
        used = np.flatnonzero(mask.any((0, 1)))
        t = (np.arange(mask.shape[2]) - used[0]) / max(1, used[-1] - used[0])
        shaft = (t > 0.2) & (t < 0.8)
        limit = np.where(shaft, np.maximum(2, 0.5 * d.max((0, 1))), limit)
        fill[:, :, shaft] = MATERIAL['marrow']
    fill[d <= limit] = MATERIAL['bone']
    return fill


def canal_centers(spine, first=None, last=None):
    found = []
    for k in range(source_layer(850) if first is None else first, source_layer(1492) if last is None else last):
        holes = ndi.binary_fill_holes(spine[:, :, k]) & ~spine[:, :, k]
        marks, n = ndi.label(holes)
        for m in range(1, n + 1):
            x, y = np.nonzero(marks == m)
            cx = LOW[0] + x.mean() + 0.5
            if abs(cx) < 8 and 90 < len(x) < 900:
                found.append((k, cx, LOW[1] + y.mean() + 0.5))
    return np.array(found)


def carried_canal():
    """The canal in her slimmer spine is hard to make out, so it is found in the source's spine and moved along with the bones."""
    from parts import raw, source_parts
    spine = np.zeros(SHAPE, bool)
    for file, _, kind in source_parts():
        if kind == 'spine':
            first, mask = solid(raw(file).astype(np.float64))
            spine[tuple(slice(a, a + n) for a, n in zip(first, mask.shape))] |= mask
    k, x, y = canal_centers(spine, layer(850), layer(1492)).T
    from bones import trunk
    x, y, z = trunk(np.stack([x, y, height(k)], 1)).T
    order = np.argsort(z)
    return np.stack([(z - LOW[2]) / STEP[2] - 0.5, x, y], 1)[order]


def arm_in(o, inside, z, k, box):
    a = np.zeros_like(inside)
    parts = reach[:, :, k][box]
    if z <= 1000:
        a = inside & arm[:, :, k][box]
    elif z < 1335 and (parts == 1).any():
        index = ndi.distance_transform_edt(parts == 0, return_distances=False, return_indices=True)
        a = ndi.binary_opening(inside & (parts[index[0], index[1]] == 1) & ~leg[:, :, k][box], iterations=2)
    marks, n = ndi.label(inside)
    for i in range(1, n + 1):
        if arm[:, :, k][box][marks == i].mean() > 0.7:
            a |= marks == i
    if SEX == 'male' and 1000 < z < 1335 and a.any():
        # Crumbs that no longer touch the trunk go with the arm.
        marks, n = ndi.label(inside & ~a)
        if n > 1:
            a |= (marks > 0) & (marks != np.bincount(marks.ravel())[1:].argmax() + 1)
    return a


def paint_layer(k):
    full = np.zeros(SHAPE[:2], np.uint8), np.zeros(SHAPE[:2], np.uint8), np.zeros(SHAPE[:2], bool)
    if not body[:, :, k].any():
        return full
    spans = [np.flatnonzero(body[:, :, k].any(axis)) for axis in (1, 0)]
    box = tuple(slice(max(0, s[0] - 25), s[-1] + 26) for s in spans)
    o, m, inside = organ[:, :, k][box].copy(), material[:, :, k][box].copy(), body[:, :, k][box]
    x, y, z = source_place(k)
    x, y = x[box], y[box]
    at_x = (LOW[0] + np.arange(SHAPE[0]) + 0.5)[box[0], None]
    at_y = (LOW[1] + np.arange(SHAPE[1]) + 0.5)[None, box[1]]
    is_ = lambda *ids: np.isin(o, [ORGAN[i] for i in ids])
    gap = lambda: inside & (o == 0)
    ear = gap() & ears[:, :, k][box]

    def put(where, organ_name, material_name):
        o[where] = ORGAN[organ_name]
        m[where] = MATERIAL[material_name]

    if z > 1440:
        skull = is_('skull', 'cartilage')
        brain = is_('brain', 'brainstem', 'csf')
        if brain.any():
            put(closing(is_('brain'), 3) & gap(), 'brain', 'brain')
            cavity = ndi.binary_fill_holes(closing(brain | skull, 7)) if z > 1500 else closing(brain, 7)
            put(cavity & gap() & (y > (-168 if z > 1545 else -118)), 'csf', 'water')
        if 1478 < z < 1552:
            nose = closing(skull, 14) & gap() & (y < -104) & (np.abs(x) < (15 if z > 1508 else 30))
            put(ndi.binary_erosion(nose), 'airway', 'air')
        if 1444 < z < 1488:
            put(gap() & (np.abs(x) < 23) & (y > -174) & (y < -124), 'muscle', 'muscle')
    if 1476 < z < 1500:
        put(gap() & ((x / 13) ** 2 + ((y + 122) / 11) ** 2 < 1), 'airway', 'air')
    if 1416 < z < 1496:
        put(~is_('spine', 'throat', 'tongue', 'thyroid') & inside & ((x / 9) ** 2 + ((y + 113) / 5) ** 2 < 1), 'airway', 'air')

    if centers is not None and centers[0, 0] <= k <= centers[-1, 0]:
        cx = np.interp(k, centers[:, 0], centers[:, 1])
        cy = np.interp(k, centers[:, 0], centers[:, 2])
        free = inside & (is_('fat', 'muscle') | (o == 0))
        put(free & ((at_x - cx) ** 2 + (at_y - cy) ** 2 < 81), 'csf', 'water')
        end = height(k) - CORD_END if SEX == 'female' else z - 1085
        if end > 0:
            # It comes to a point over its last centimeters.
            wide = np.clip(0.35 + end / 40, 0, 1) if SEX == 'female' else 1.0
            put(is_('csf') & (((at_x - cx) / (6.5 * wide)) ** 2 + ((at_y - cy) / (5 * wide)) ** 2 < 1), 'cord', 'brain')

    heart = is_('heart')
    if heart.sum() > 50:
        walls = heart | (is_('arteries', 'veins') & (np.abs(x - 20) < 75) & (y < -75))
        put(ndi.binary_fill_holes(closing(walls, 5) | closing(heart, 20)) & gap(), 'heart', 'blood')
    bowel = is_('bowel')
    if bowel.any():
        put(ndi.binary_fill_holes(closing(bowel, 4)) & gap(), 'bowel', 'soft')

    if is_('breasts').any():
        put(closing(is_('breasts'), 13) & gap(), 'breasts', 'soft')
    # Under the skin of the scrotum and the penis there is thin muscle and loose tissue, but no fat.
    put(gap() & pouch[:, :, k][box], 'skin', 'soft')
    put(closing(is_('muscle', 'ribs', 'cartilage', 'spine', 'pelvis', 'arms', 'legs', 'femurs'), 4) & gap(), 'muscle', 'muscle')
    if gap().any() and (o > 0).any():
        seal = closing(o > 0, 2.5) & gap()
        nearest = ndi.distance_transform_edt(o == 0, return_distances=False, return_indices=True)
        neighbor = o[nearest[0], nearest[1]]
        for organ_name, material_name in SEALED.items():
            put(seal & (neighbor == ORGAN[organ_name]), organ_name, material_name)
    put(gap(), 'fat', 'fat')
    rim = ndi.distance_transform_edt(np.pad(inside, 1))[1:-1, 1:-1] <= 2
    put((rim & (o != ORGAN['eyes'])) | ear, 'skin', 'skin')
    o[~inside] = 0
    m[~inside] = 0

    a = arm_in(o, inside, z, k, box)
    for whole, part in zip(full, (o, m, a)):
        whole[box] = part
    return full


def nearest_skin():
    from scipy.spatial import cKDTree

    from human import base, person, sample, skeleton, smooth_mesh
    points, _, uv = smooth_mesh(person(SEX), 'body', 0)
    _, order, weights = skeleton()
    limb = [i for i, n in enumerate(order) if n.startswith(('upperarm', 'lowerarm', 'wrist', 'finger', 'metacarpal'))]
    used = np.unique(base()[2][base()[4] == 'body'])
    low = [i for i, n in enumerate(order) if n.startswith(('pelvis', 'upperleg', 'lowerleg', 'foot', 'toe'))]
    on_arm, on_leg, on_ear = weights[used][:, limb].sum(1) > 0.5, weights[used][:, low].sum(1) > 0.5, sample('ears', uv) > 0.5
    small = np.stack(np.meshgrid(*[np.arange(0, n, s) for n, s in zip(SHAPE, (4, 4, 2))], indexing='ij'), -1)
    far, near = cKDTree(points).query((LOW + (small + [2, 2, 1]) * STEP).reshape(-1, 3), distance_upper_bound=140, workers=4)
    near = np.where(np.isfinite(far), near, 0)
    grow = lambda flags: np.repeat(np.repeat(np.repeat(flags.reshape(small.shape[:3]), 4, 0), 4, 1), 2, 2)[:SHAPE[0], :SHAPE[1], :SHAPE[2]]
    return grow(on_arm[near] & np.isfinite(far)), grow(on_leg[near] & np.isfinite(far)), grow(on_ear[near] & (far < 8))


if __name__ == '__main__':
    parts = [unpack(p) for p in pickle.load(open(CACHE / 'solids.pkl', 'rb'))]
    organ = np.zeros(SHAPE, np.uint8)
    material = np.zeros(SHAPE, np.uint8)
    body = np.zeros(SHAPE, bool)

    def stamp(corners, top=None):
        first, mask = solid(corners)
        if top is not None:
            mask = mask[:, :, :max(0, top - first[2])]
        body[tuple(slice(a, a + n) for a, n in zip(first, mask.shape))] |= mask

    pouch = np.zeros(SHAPE, bool)
    points, faces, _ = skin()
    stamp(points[faces])
    stamp(eyeball())
    if SEX == 'male':
        # The neutral body that is wrapped around him has no penis or scrotum, and closes the cleft between the buttocks. Above the neck only the neutral body counts, because his mouth is open.
        import jason
        neck = layer(1400)
        body[:, :, :neck] = False
        stamp(jason.outer_skin(), neck)
        known = body.copy()
    fill(body)
    # Where the skin touches itself, a single slice can fail to close. Its neighbors know what is missing.
    body[:, :, 1:-1] |= body[:, :, :-2] & body[:, :, 2:]
    fill(body)
    if SEX == 'male':
        # In some slices the scrotum and the thighs close a ring around the air behind it. That air is open below, so it is no part of the body.
        import scrotum
        box = tuple(slice(int((a - l) / s), int((b - l) / s)) for a, b, l, s in zip((-45, -235, 735), (45, -125, 835), LOW, STEP))
        air, _ = ndi.label(~known[box])
        body[box] &= air != np.bincount(air.ravel())[1:].argmax() + 1
        cells = np.argwhere(body[box]) + [s.start for s in box]
        # The penis reaches further forward than that box.
        ahead = tuple(slice(int((a - l) / s), int((b - l) / s)) for a, b, l, s in zip((-45, -275, 735), (45, -235, 845), LOW, STEP))
        cells = np.concatenate([cells, np.argwhere(body[ahead]) + [s.start for s in ahead]])
        pouch[tuple(cells[scrotum.inside(LOW + (cells + 0.5) * STEP)].T)] = True
    low, high = source_layer(740), source_layer(900)
    body[:, :, low:high] = ndi.gaussian_filter(body[:, :, low:high].astype(np.float32), (1.2, 1.2, 0.6)) > 0.5
    arm, leg, ears = nearest_skin()
    reach = np.zeros(SHAPE, np.uint8)
    order = {kind: i for i, (kind, _, _) in enumerate(PAINT)}
    paint = {kind: (ORGAN[o], MATERIAL[m]) for kind, o, m in PAINT}
    for name, kind, box, mask in sorted((p for p in parts if p[1] in order), key=lambda p: order[p[1]]):
        organ[box][mask] = paint[kind][0]
        value = np.full(mask.shape, paint[kind][1], np.uint8)
        if kind in BONES:
            value = bone_interior(name, kind, mask)
        elif kind in ('stomach', 'bladder', 'gallbladder'):
            d = depth(mask)
            front = np.stack([source_place(k)[1][box[0], box[1]] - 0.5 for k in range(box[2].start, box[2].stop)], -1)
            if kind == 'stomach':
                value[(d > 3) & (front < -172)] = MATERIAL['air']
            value[d <= (3 if kind != 'gallbladder' else 1)] = MATERIAL['soft']
        elif name == 'colon':
            value[depth(mask) > 9] = MATERIAL['air']
        elif kind in ('trachea', 'bronchi'):
            value[depth(mask) <= 1] = MATERIAL['soft']
        material[box][mask] = value[mask]
        limb = kind == 'arms' or any(word in name for word in UPPER_ARM) or (kind in ('muscle', 'tendons', 'arteries', 'veins', 'nerves', 'ligaments', 'cartilage', 'lymph') and arm[box][mask].mean() > 0.6)
        reach[box][mask] = 1 if limb else 2
    back_map()
    centers = canal_centers(organ == ORGAN['spine']) if SEX == 'male' else carried_canal()
    with Pool(5) as pool:
        for k, (o, m, a) in enumerate(pool.imap(paint_layer, range(SHAPE[2]), chunksize=8)):
            organ[:, :, k], material[:, :, k], arm[:, :, k] = o, m, a
    np.savez(CACHE / 'tissues.npz', organ=organ, material=material, arm=arm, body=body)
    density = json.load(open(CACHE.parents[2] / 'src/body/model/materials.json'))['materials']
    density = np.array([density.get(name, {'density': 1})['density'] for name in MATERIALS])
    cell = 2e-3
    mass = np.bincount((organ.astype(np.uint16) * 16 + material).ravel(), minlength=16 * (len(ORGANS) + 1)).reshape(-1, 16)[:, :15] * density * cell
    print('mass kg', round(mass[1:].sum() / 1000, 1), {name: round(float(mass[i].sum())) for name, i in ORGAN.items()})
    print({name: round(float(mass[1:, i].sum())) for name, i in MATERIAL.items()})
