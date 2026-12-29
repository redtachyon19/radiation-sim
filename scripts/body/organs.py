"""Puts the organs into her. They fitted the source's skeleton, so they move with the bones around them, by the same map as the muscles."""
import re
from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi

import bones
import flesh
from female import smooth

HEAD = r'pituitary|pineal|optic'


@lru_cache
def nipple():
    """The tip of her left nipple. The painted skin is darkest around it, and there it is the point furthest forward."""
    import panam
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    model = panam.load()
    body, mine = panam.placed(model)[0]['body'], model['body_material'] == model['body_materials'].tolist().index('BODY---torso')
    ids, first = np.unique(model['body_quads'][mine], return_index=True)
    points, uv = body[ids], model['body_uv'][model['body_maps'][mine].ravel()[first]] % 1
    near = (points[:, 0] > 50) & (points[:, 0] < 140) & (points[:, 2] > 1120) & (points[:, 2] < 1240) & (points[:, 1] < -190)
    points, uv = points[near], uv[near]
    paint = np.asarray(Image.open(panam.FILES / 'textures' / 'PanamTorso_D.png').convert('L').resize((1024, 1024))).astype(float)
    light = ndi.map_coordinates(paint, [(1 - uv[:, 1]) * 1023, uv[:, 0] * 1023], order=1)
    dark = np.clip(np.median(light) - light, 0, None) ** 2
    middle = (points * dark[:, None]).sum(0) / dark.sum()
    close = points[np.linalg.norm((points - middle)[:, [0, 2]], axis=1) < 11]
    return close[close[:, 1].argmin()]


@lru_cache
def field():
    """The map of the muscles, evened out: an organ does not follow every single rib."""
    kept = np.load(flesh.SAVED)
    return flesh.soften(kept['field'], kept['inside'], 2.5).astype(np.float32)


@lru_cache
def skull_base():
    return bones.cloud('occipital bone')[:, 2].min()


def prepare():
    """Everything that all parts share, worked out once before the work is divided."""
    import female
    import glands
    flesh.prepare()
    field(), skull_base(), glands.left('lobes'), glands.left('ducts'), female.womb(), female.opening()
    in_head(np.array([[0.0, -100, skull_base()]]))
    bones.moves(), bones.jaw(np.zeros((1, 3))), bones.trunk(np.zeros((1, 3)))


def carried(points):
    return points + flesh.look(field(), points)


def in_head(points):
    """Inside the skull everything moves with the skull. Below it, this passes into the movement of the neck."""
    up = smooth(skull_base() - 18, skull_base() + 4, points[:, 2])[:, None]
    return up * bones.skull(points) + (1 - up) * carried(points)


def fit(name, kind, points):
    from place import tuck
    if kind in ('brain', 'brainstem', 'ventricles') or re.search(HEAD, name):
        return in_head(points)
    own = flesh.clearance(flesh.saved()[2], points)
    points = tuck(carried(points), 5.0, 14.0)
    if kind in ('lungs', 'heart', 'liver', 'spleen', 'kidneys', 'stomach', 'trachea', 'esophagus', 'bowel', 'rectum', 'bladder', 'arteries', 'veins', 'muscle'):
        points = flesh.off_bone(points, own)
    if kind in ('arteries', 'veins'):
        # The vessels of the thigh run between its muscles, so they move out with them.
        import groin
        import hips
        points = groin.close(hips.fill(points))
    return points


@lru_cache
def canal(which):
    """The middle of an opening that the model has: its lower and its upper end."""
    import panam
    model = panam.load()
    names = model['body_materials'].tolist()
    found = panam.placed(model)[0]['body'][np.unique(model['body_quads'][model['body_material'] == names.index(which)])]
    low, high = np.quantile(found[:, 2], [0.25, 0.9])
    return found[found[:, 2] <= low].mean(0) * [0, 1, 1], found[found[:, 2] >= high].mean(0) * [0, 1, 1]


def join_canal(points):
    """The lower end of the rectum goes on into the canal that the model has."""
    low = points[:, 2].min()
    end = points[points[:, 2] < low + 6].mean(0)
    goal = np.array([0.0, -80.0, 812.0])
    return points + smooth(low + 45, low + 4, points[:, 2])[:, None] * (goal - end)


@lru_cache
def chest():
    """How far forward her skin and the muscles of her chest reach, on a grid of 2 mm."""
    import truth
    from parts import raw, source_parts
    mask, low = truth.part([-200, -270, 1080], [200, -40, 1360])
    skin = np.where(mask.any(1), mask.argmax(1), np.nan) * 1.0 + low[1]
    points = np.concatenate([flesh.fit(raw(f).reshape(-1, 3).astype(float), n)[::2] for f, n, k in source_parts()
                             if k == 'muscle' and re.search(r'pectoral|serratus anterior|external oblique|rectus abdominis|external intercostal', n)]
                            + [bones.place_bone(n, bones.cloud(n))[::2] for n in bones.files() if n.endswith(' rib') or 'costal cart' in n or 'sternum' in n])
    wall = np.full(skin.shape, np.inf)
    i, k = np.floor((points[:, 0] - low[0])).astype(int), np.floor((points[:, 2] - low[2]) / 2).astype(int)
    good = (i >= 0) & (i < wall.shape[0]) & (k >= 0) & (k < wall.shape[1])
    np.minimum.at(wall, (i[good], k[good]), points[good, 1])
    fill = lambda v, bad: v[tuple(ndi.distance_transform_edt(bad, return_distances=False, return_indices=True))]
    wall = fill(wall, np.isinf(wall))
    # Between the points that were sampled, the front of the muscle still counts.
    wall = ndi.gaussian_filter(ndi.minimum_filter(ndi.median_filter(wall, 5), (9, 5)), (2, 1))
    return ndi.gaussian_filter(fill(skin, np.isnan(skin)), (1, 0.5)), wall, low


def around(values, angle):
    """Reads values that are given for evenly spaced directions."""
    n = len(values)
    return np.interp((angle + np.pi) / (2 * np.pi) * n, np.arange(-1, n + 2), np.concatenate([values[-1:], values, values[:2]]))


def base(z):
    """How far back the breast goes at each height. At the side the ribs curve away behind it, so there it ends before the muscle: at the crease where it meets the flank."""
    return nipple()[1] + 46 + 0.35 * np.clip(np.asarray(z) - 1120, 0, 90)


def spot(out, up):
    """The skin and the chest muscle at a place given from the nipple. Both glands get the same shape, so the side with less room counts."""
    skin, wall, low = chest()
    row = (nipple()[2] + up - low[2]) / 2 - 0.5
    look = lambda v: [ndi.map_coordinates(v, [side * (nipple()[0] + out) - low[0] - 0.5, row], order=1, mode='nearest') for side in (1, -1)]
    return np.maximum(*look(skin)), np.minimum(np.minimum(*look(wall)), base(nipple()[2] + up))


@lru_cache
def reach():
    """How far from the nipple the gland can extend in each direction: up to where the breast gets thin."""
    directions = np.linspace(-np.pi, np.pi, 72, endpoint=False)
    r = np.arange(8, 90.0)
    skin, wall = (v.reshape(72, -1) for v in spot(np.outer(np.cos(directions), r).ravel(), np.outer(np.sin(directions), r).ravel()))
    thin = wall - skin < 16
    far = np.minimum(np.where(thin.any(1), r[thin.argmax(1)], r[-1]) - 3, 68)
    return ndi.gaussian_filter1d(ndi.minimum_filter1d(far, 5, mode='wrap'), 2, mode='wrap')
