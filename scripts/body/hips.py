"""Fills her hips and upper thighs with muscle. The muscles come from a slimmer man, so they grow outward from the thigh bone until only a
normal layer of fat is left between them and her skin. All of them move with one map, so they keep their order and stay on their bones."""
import re
from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi

import bones
import truth
from female import smooth

MUSCLES = r'gluteus|tensor fasciae|sartorius|semitendinosus|semimembranosus|biceps femoris|vastus|rectus femoris|adductor (longus|brevis|magnus|minimus)|gracilis|pectineus|iliotibial|quadratus femoris|gemellus|obturator externus|piriformis'
# These slide over the knob of the thigh bone, so only the pelvis holds them.
SLIDING = r'iliotibial|tensor fasciae|gluteus maximus'
LOW, HIGH, RISE = 480.0, 1000.0, 8.0
TURN = 120  # directions around the bone: 0 is her outer side, a quarter turn on is her back
CORE = 14.0
# How thick the fat stays, in mm, for each direction (outer side, back, inner side, front): on the thigh and at the hip.
THIGH = (7.0, 7.0, 7.0, 6.0)
HIP = (9.0, 9.0, 8.0, 8.0)


@lru_cache
def skin():
    mask, low = truth.part([-235, -265, LOW - 20], [235, 50, HIGH + 20])
    return truth.Field(mask, low, truth.solids.STEP)


@lru_cache
def axis(side):
    """The middle of the thigh bone at each height. Above its head it goes straight up."""
    name = f'{"left" if side > 0 else "right"} femur'
    points = bones.place_bone(name, bones.cloud(name))
    rows = np.arange(LOW, HIGH + 1, RISE)
    top = points[:, 2].max() - 24
    middle = np.array([(lambda p: (p.min(0) + p.max(0)) / 2)(points[np.abs(points[:, 2] - min(z, top)) < 7, :2]) for z in rows])
    return rows, ndi.gaussian_filter1d(middle, 3, axis=0, mode='nearest')


def polar(points, side):
    rows, middle = axis(side)
    off = points[:, :2] - np.stack([np.interp(points[:, 2], rows, middle[:, k]) for k in (0, 1)], 1)
    return np.arctan2(off[:, 1], off[:, 0] * side), np.hypot(*off.T), off


def at(values, angle, z):
    return ndi.map_coordinates(np.concatenate([values, values[:1]]), [(angle % (2 * np.pi)) / (2 * np.pi) * TURN, (z - LOW) / RISE], order=1, mode='nearest')


def middling(values):
    """Drops single odd values. The directions go around in a circle."""
    return ndi.median_filter(np.pad(values, ((4, 4), (0, 0)), mode='wrap'), (5, 3), mode='nearest')[4:-4]


@lru_cache
def shape(side):
    """For each direction and height: how far out the muscles may reach, how far they reach now, and how much further they should."""
    import flesh
    from parts import raw, source_parts
    word = 'left' if side > 0 else 'right'
    points = np.concatenate([flesh.base_fit(np.unique(raw(f).reshape(-1, 3).astype(float), axis=0)) for f, n, _ in source_parts() if word in n and re.search(MUSCLES, n) and 'iliotibial' not in n])
    points = points[(points[:, 2] > LOW - 4) & (points[:, 2] < HIGH + 4)]
    rows, middle = axis(side)
    angle, r, _ = polar(points, side)
    now = np.zeros((TURN, len(rows)))
    np.maximum.at(now, (np.round((angle % (2 * np.pi)) / (2 * np.pi) * TURN).astype(int) % TURN, np.clip(np.round((points[:, 2] - LOW) / RISE).astype(int), 0, len(rows) - 1)), r)
    blur = lambda v, a, b: ndi.gaussian_filter(v, (a, b), mode=('wrap', 'nearest'))
    now = blur(middling(ndi.maximum_filter(now, (5, 3), mode=('wrap', 'nearest'))), 2, 1)

    turn = np.arange(TURN) / TURN * 2 * np.pi
    reach = np.arange(0, 220.0)
    spots = np.stack([middle[None, :, None, 0] + side * np.cos(turn)[:, None, None] * reach, middle[None, :, None, 1] + np.sin(turn)[:, None, None] * reach,
                      np.broadcast_to(rows[None, :, None], (TURN, len(rows), len(reach)))], -1)
    deep = skin()(spots.reshape(-1, 3))[0].reshape(spots.shape[:3])
    gone = (deep < 0) & (reach > 20)
    end = np.where(gone.any(2), gone.argmax(2), len(reach) - 1)
    quarter = np.arange(5) * np.pi / 2
    thigh, hip = (np.interp(turn, quarter, (*v, v[0]))[:, None] for v in (THIGH, HIP))
    fat = blur(thigh + (hip - thigh) * smooth(760, 830, rows), 4, 0)
    good = (deep >= fat[..., None]) & (np.arange(len(reach)) < end[..., None])
    goal = np.where(good.any(2), len(reach) - 1 - good[:, :, ::-1].argmax(2), CORE)
    # Toward the middle of the pelvis there is no skin of this side to reach, so nothing moves there.
    across = np.take_along_axis(spots[..., 0] * side, end[..., None], 2)[..., 0]
    free = blur((across > 2).astype(float), 3, 2) ** 2
    more = np.clip(goal - now, -4, 60)
    more = blur(middling(more), 2.5, 1.5) * free
    # Where these muscles hardly reach, and at the front above the groin, the belly wall lies in the way instead.
    degrees = np.degrees(turn)[:, None]
    belly = smooth(185, 205, degrees) * smooth(330, 300, degrees) * smooth(845, 885, rows)
    more = blur(more * smooth(18, 32, now) * (1 - belly), 1.5, 1)
    return blur(middling(goal), 2.5, 1.5), now, more * smooth(530, 610, rows) * smooth(985, 900, rows)


@lru_cache
def pelvis():
    from scipy.spatial import cKDTree
    return cKDTree(np.concatenate([bones.place_bone(n, bones.cloud(n)) for n in bones.files() if any(w in n for w in ('hip bone', 'sacrum', 'coccyx'))]))


@lru_cache
def band(side):
    """How far out the band on the outer side of the thigh lies: a smooth surface that stays just above the muscles below it."""
    import flesh
    from parts import named, raw
    word = 'left' if side > 0 else 'right'
    under = np.full((TURN, len(axis(side)[0])), CORE)
    for name in ('gluteus medius', 'gluteus minimus', 'vastus lateralis'):
        corners = raw(named(f'{word} {name}')[0]).reshape(-1, 3).astype(float)
        points, index = np.unique(corners, axis=0, return_inverse=True)
        t = fill(flesh.base_fit(points), name)[index.ravel()].reshape(-1, 3, 3)
        share = np.array([(i, j, 5 - i - j) for i in range(6) for j in range(6 - i)]) / 5
        points = np.einsum('ka,nab->nkb', share, t).reshape(-1, 3)
        points = points[(points[:, 2] > LOW) & (points[:, 2] < HIGH)]
        angle, r, _ = polar(points, side)
        np.maximum.at(under, (np.round((angle % (2 * np.pi)) / (2 * np.pi) * TURN).astype(int) % TURN, np.round((points[:, 2] - LOW) / RISE).astype(int)), r)
    modes = ('wrap', 'nearest')
    top = np.maximum(shape(side)[0], ndi.maximum_filter(under, (5, 3), mode=modes) + 4.0)
    return ndi.gaussian_filter(top, (1.5, 1), mode=modes)


def fill(points, name=''):
    import flesh
    out = points.copy()
    clear = pelvis().query(points)[0] if re.search(SLIDING, name) else flesh.clearance(flesh.saved()[1], points)
    for side in (1, -1):
        ids = np.flatnonzero((points[:, 0] * side > 0) & (points[:, 2] > LOW) & (points[:, 2] < HIGH))
        if not len(ids):
            continue
        p = points[ids]
        angle, r, off = polar(p, side)
        _, now, more = (at(v, angle, p[:, 2]) for v in shape(side))
        share = np.clip((r - CORE) / np.maximum(12, now - CORE), 0, 1) * smooth(0, 13, clear[ids])
        push = more * share
        if 'iliotibial' in name:
            # This band lies over all the others, so it goes all the way out and bridges the hollows around the knob.
            # Its own outer face is measured first, so that it keeps its thickness.
            much = smooth(530, 610, p[:, 2]) * smooth(960, 890, p[:, 2]) * smooth(0, 13, clear[ids])
            face = np.full((TURN, len(axis(side)[0])), np.nan)
            np.fmax.at(face, (np.round((angle % (2 * np.pi)) / (2 * np.pi) * TURN).astype(int) % TURN, np.round((p[:, 2] - LOW) / RISE).astype(int)), r)
            face = face[tuple(ndi.distance_transform_edt(np.isnan(face), return_distances=False, return_indices=True))]
            face = ndi.gaussian_filter(ndi.maximum_filter(face, (3, 3), mode='nearest'), (1.5, 1), mode='nearest')
            push = np.clip(at(band(side), angle, p[:, 2]) - np.clip(at(face, angle, p[:, 2]) - r, 0, 3) - r, -8, 45) * much
        out[ids, :2] += off / np.maximum(1, r)[:, None] * push[:, None]
    much = smooth(530, 610, points[:, 2]) * smooth(985, 930, points[:, 2]) * (np.abs(points[:, 0]) < 225)
    return truth.ease(out, skin(), 3.0, 8.0, much)


def prepare():
    pelvis(), band(1), band(-1)
