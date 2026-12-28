import json
import pickle
from multiprocessing import Pool

import numpy as np
from scipy import ndimage as ndi

from parts import CACHE, SEX
from solids import LOW, SHAPE, STEP, solid

ORGANS = ['skin', 'fat', 'muscle', 'skull', 'spine', 'ribs', 'pelvis', 'femurs', 'legs', 'arms', 'brain', 'brainstem', 'csf', 'eyes', 'cord',
          'airway', 'esophagus', 'lungs', 'heart', 'liver', 'gallbladder', 'stomach', 'spleen', 'pancreas', 'kidneys', 'glands', 'bowel',
          'bladder', 'rectum', 'prostate', 'testes', 'reproductive', 'arteries', 'veins', 'tumor', 'uterus', 'cervix', 'ovaries', 'vagina', 'breasts']
MATERIALS = ['air', 'lung', 'fat', 'water', 'soft', 'muscle', 'brain', 'blood', 'liver', 'cartilage', 'spongiosa', 'bone', 'titanium', 'skin', 'marrow']
ORGAN = {name: i + 1 for i, name in enumerate(ORGANS)}
MATERIAL = {name: i for i, name in enumerate(MATERIALS)}

PAINT = [
    ('glandular', 'breasts', 'soft'),
    ('tendons', 'muscle', 'soft'), ('muscle', 'muscle', 'muscle'), ('glands', 'glands', 'soft'), ('gums', 'skull', 'soft'),
    ('lungs', 'lungs', 'lung'), ('liver', 'liver', 'liver'), ('gallbladder', 'gallbladder', 'water'), ('spleen', 'spleen', 'liver'),
    ('pancreas', 'pancreas', 'soft'), ('kidneys', 'kidneys', 'muscle'), ('ureters', 'kidneys', 'soft'), ('bowel', 'bowel', 'soft'),
    ('stomach', 'stomach', 'water'), ('esophagus', 'esophagus', 'soft'), ('bladder', 'bladder', 'water'), ('rectum', 'rectum', 'soft'),
    ('reproductive', 'reproductive', 'soft'), ('testes', 'testes', 'soft'), ('prostate', 'prostate', 'soft'), ('urethra', 'reproductive' if SEX == 'male' else 'bladder', 'soft'),
    ('uterus', 'uterus', 'muscle'), ('cervix', 'cervix', 'soft'), ('vagina', 'vagina', 'soft'), ('tubes', 'ovaries', 'soft'), ('ovaries', 'ovaries', 'soft'),
    ('heart', 'heart', 'muscle'), ('arteries', 'arteries', 'blood'), ('veins', 'veins', 'blood'), ('bronchi', 'airway', 'air'),
    ('trachea', 'airway', 'air'), ('larynx', 'airway', 'cartilage'), ('cartilage', 'ribs', 'cartilage'), ('discs', 'spine', 'cartilage'),
    ('ribs', 'ribs', 'bone'), ('spine', 'spine', 'bone'), ('pelvis', 'pelvis', 'bone'), ('arms', 'arms', 'bone'), ('legs', 'legs', 'bone'),
    ('femurs', 'femurs', 'bone'), ('eyes', 'eyes', 'water'), ('brain', 'brain', 'brain'), ('brainstem', 'brainstem', 'brain'),
    ('ventricles', 'csf', 'water'), ('skull', 'skull', 'bone'), ('teeth', 'skull', 'bone'),
]
LONG = ('femur', 'humerus', 'tibia', 'fibula', 'radius', 'ulna', 'metacarpal', 'metatarsal')
BONES = {'skull': 2.0, 'ribs': 1.5, 'spine': 1.0, 'pelvis': 1.5, 'arms': 1.5, 'legs': 1.5, 'femurs': 1.5}
SEALED = {'muscle': 'muscle', 'lungs': 'lung', 'liver': 'liver', 'heart': 'muscle', 'brain': 'brain', 'bowel': 'soft', 'stomach': 'soft'}
UPPER_ARM = ('humerus', 'biceps brachii', 'triceps brachii', 'brachialis', 'coracobrachialis', 'deltoid')
LEAN = 1 if SEX == 'male' else 0.9

organ = None
material = None
arm = None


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


def source_place(k):
    if SEX == 'female':
        import female
        return female.source_place(k)
    x, y = (LOW[i] + np.arange(SHAPE[i]) + 0.5 for i in (0, 1))
    return x[:, None], y[None, :], height(k)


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


def canal_centers(spine):
    found = []
    for k in range(source_layer(850), source_layer(1492)):
        holes = ndi.binary_fill_holes(spine[:, :, k]) & ~spine[:, :, k]
        marks, n = ndi.label(holes)
        for m in range(1, n + 1):
            x, y = np.nonzero(marks == m)
            cx = LOW[0] + x.mean() + 0.5
            if abs(cx) < 8 and 90 < len(x) < 900:
                found.append((k, cx, LOW[1] + y.mean() + 0.5))
    return np.array(found)


def paint_layer(k):
    o, m, a = organ[:, :, k].copy(), material[:, :, k].copy(), arm[:, :, k].copy()
    inside = body[:, :, k]
    if not inside.any():
        return o, m, a
    x, y, z = source_place(k)
    at_x = (LOW[0] + np.arange(SHAPE[0]) + 0.5)[:, None]
    at_y = (LOW[1] + np.arange(SHAPE[1]) + 0.5)[None, :]
    is_ = lambda *ids: np.isin(o, [ORGAN[i] for i in ids])
    gap = lambda: inside & (o == 0)

    def put(where, organ_name, material_name):
        o[where] = ORGAN[organ_name]
        m[where] = MATERIAL[material_name]

    if z > 1440:
        skull = is_('skull')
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
        put((o != ORGAN['spine']) & inside & ((x / 9) ** 2 + ((y + 113) / 5) ** 2 < 1), 'airway', 'air')

    if centers is not None and centers[0, 0] <= k <= centers[-1, 0]:
        cx = np.interp(k, centers[:, 0], centers[:, 1])
        cy = np.interp(k, centers[:, 0], centers[:, 2])
        free = inside & (is_('fat', 'muscle') | (o == 0))
        put(free & ((at_x - cx) ** 2 + (at_y - cy) ** 2 < 81), 'csf', 'water')
        if z > 1085:
            put(is_('csf') & (((at_x - cx) / 6.5) ** 2 + ((at_y - cy) / 5) ** 2 < 1), 'cord', 'brain')

    heart = is_('heart')
    if heart.sum() > 50:
        walls = heart | (is_('arteries', 'veins') & (np.abs(x - 20) < 75) & (y < -75))
        put(ndi.binary_fill_holes(closing(walls, 5) | closing(heart, 20)) & gap(), 'heart', 'blood')
    bowel = is_('bowel')
    if bowel.any():
        put(ndi.binary_fill_holes(closing(bowel, 4)) & gap(), 'bowel', 'soft')

    if is_('breasts').any():
        put(closing(is_('breasts'), 13) & gap(), 'breasts', 'soft')
    put(closing(is_('muscle', 'ribs', 'spine', 'pelvis', 'arms', 'legs', 'femurs'), 4) & gap(), 'muscle', 'muscle')
    if gap().any() and (o > 0).any():
        seal = closing(o > 0, 2.5) & gap()
        nearest = ndi.distance_transform_edt(o == 0, return_distances=False, return_indices=True)
        neighbor = o[nearest[0], nearest[1]]
        for organ_name, material_name in SEALED.items():
            put(seal & (neighbor == ORGAN[organ_name]), organ_name, material_name)
    put(gap(), 'fat', 'fat')
    rim = ndi.distance_transform_edt(np.pad(inside, 1))[1:-1, 1:-1] <= 2
    put((rim & (o != ORGAN['eyes'])) | (inside & ears[:, :, k]), 'skin', 'skin')
    o[~inside] = 0
    m[~inside] = 0

    marks, n = ndi.label(inside)
    for i in range(1, n + 1):
        blob = marks == i
        bones = set(np.unique(o[blob]))
        if z < 1000 and abs(LOW[0] + np.nonzero(blob)[0].mean()) > 195 * LEAN:
            a |= blob
        elif ORGAN['arms'] in bones and not bones & {ORGAN[b] for b in ('ribs', 'spine', 'pelvis', 'femurs')}:
            a |= blob
    if 700 < z < 1335 and not a.any():
        limb = reach[:, :, k] == 1
        if limb.any():
            index = ndi.distance_transform_edt(reach[:, :, k] == 0, return_distances=False, return_indices=True)
            cut = inside & (reach[:, :, k][index[0], index[1]] == 1)
            a |= ndi.binary_opening(cut, iterations=2)
    return o, m, a


def leaks(body):
    tall = ndi.binary_closing(np.pad(body, ((0, 0), (0, 0), (8, 8)), mode='edge'), np.ones((1, 1, 15), bool))[:, :, 8:-8]
    found = np.zeros_like(body)
    middle = SHAPE[0] // 2
    for side in (slice(0, middle), slice(middle, None)):
        hollow = tall[side].sum((0, 1)) > 1.2 * body[side].sum((0, 1))
        hollow[:layer(100)] = False
        found[side] = tall[side] & hollow
    print('repaired', [round(float(height(k) + 14) / 10, 1) for k in np.flatnonzero(found.any((0, 1)))])
    return found


def whole_arms(arm, body):
    arm[:, :, 1:-1] |= arm[:, :, :-2] & arm[:, :, 2:] & body[:, :, 1:-1]
    for k in range(source_layer(700), source_layer(1380)):
        marks, n = ndi.label(body[:, :, k] & ~arm[:, :, k])
        sizes = np.bincount(marks.ravel())
        sizes[0] = 0
        for i in np.flatnonzero((sizes > 0) & (sizes < 0.2 * sizes.max())):
            blob = marks == i
            if abs(LOW[0] + np.nonzero(blob)[0].mean()) > 100 * LEAN:
                arm[:, :, k] |= blob
    return arm


if __name__ == '__main__':
    parts = [unpack(p) for p in pickle.load(open(CACHE / 'solids.pkl', 'rb'))]
    organ = np.zeros(SHAPE, np.uint8)
    material = np.zeros(SHAPE, np.uint8)
    arm = np.zeros(SHAPE, bool)
    ears = np.zeros(SHAPE, bool)
    eyes = np.zeros(SHAPE, bool)
    body = np.zeros(SHAPE, bool)
    reach = np.zeros(SHAPE, np.uint8)
    head = np.load(CACHE / 'head.npz')
    for name, kind, box, mask in parts:
        if kind == 'eyes' and name == 'eyeball':
            eyes[box] |= mask
            body[box] |= mask
        if kind != 'skin':
            continue
        if name == 'ear':
            ears[box] |= mask
        else:
            body[box] |= mask
    neck = source_layer(1400)
    first, mask = solid(head['solid'][head['solidFaces']])
    box = tuple(slice(a, a + n) for a, n in zip(first, mask.shape))
    new = np.zeros_like(body)
    new[box] = mask
    body[:, :, neck:] = new[:, :, neck:] | (body[:, :, neck:] & eyes[:, :, neck:])
    ears &= ~ndi.binary_opening(ndi.binary_fill_holes(body), iterations=6)
    body = ndi.binary_fill_holes(body)
    for k in range(SHAPE[2]):
        body[:, :, k] = ndi.binary_fill_holes(body[:, :, k])
    body |= leaks(body)
    if SEX == 'female':
        import female
        body = female.sculpt(body)
    order = {kind: i for i, (kind, _, _) in enumerate(PAINT)}
    paint = {kind: (ORGAN[o], MATERIAL[m]) for kind, o, m in PAINT}
    for name, kind, box, mask in sorted((p for p in parts if p[1] in order), key=lambda p: order[p[1]]):
        if name == 'wall of heart':
            mask = mask.copy()
        organ[box][mask] = paint[kind][0]
        value = np.full(mask.shape, paint[kind][1], np.uint8)
        if kind in BONES:
            value = bone_interior(name, kind, mask)
        elif kind in ('stomach', 'bladder', 'gallbladder'):
            d = depth(mask)
            front = np.stack([source_place(k)[1][:, box[1]] - 0.5 for k in range(box[2].start, box[2].stop)], -1)
            if kind == 'stomach':
                value[(d > 3) & (front < -172)] = MATERIAL['air']
            value[d <= (3 if kind != 'gallbladder' else 1)] = MATERIAL['soft']
        elif name == 'colon':
            value[depth(mask) > 9] = MATERIAL['air']
        elif kind in ('trachea', 'bronchi'):
            value[depth(mask) <= 1] = MATERIAL['soft']
        material[box][mask] = value[mask]
        reach[box][mask] = 1 if any(word in name for word in UPPER_ARM) else 2
    centers = canal_centers(organ == ORGAN['spine'])
    with Pool(4) as pool:
        for k, (o, m, a) in enumerate(pool.imap(paint_layer, range(SHAPE[2]), chunksize=8)):
            organ[:, :, k], material[:, :, k], arm[:, :, k] = o, m, a
    arm = whole_arms(arm, organ > 0)
    np.savez(CACHE / 'tissues.npz', organ=organ, material=material, arm=arm, body=body)
    density = json.load(open(CACHE.parents[2] / 'src/body/model/materials.json'))['materials']
    density = np.array([density.get(name, {'density': 1})['density'] for name in MATERIALS])
    cell = 2e-3
    mass = np.bincount((organ.astype(np.uint16) * 16 + material).ravel(), minlength=16 * (len(ORGANS) + 1)).reshape(-1, 16)[:, :15] * density * cell
    print('mass kg', round(mass[1:].sum() / 1000, 1), {name: round(float(mass[i].sum())) for name, i in ORGAN.items()})
    print({name: round(float(mass[1:, i].sum())) for name, i in MATERIAL.items()})
