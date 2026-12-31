"""Places the inside of the man's penis: the erectile tissue, the glans and the urethra.

The source's parts lie along a smooth arch. Each cut across that arch moves as a whole to the same place along the middle of the model's own shape,
so parts that touch each other still do. The roots stay on the pubic bones.

The line below was drawn in one resting shape, DRAWN. For any other, the parts then follow the bones of the model from there."""
from functools import lru_cache

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.spatial import cKDTree

from brawn import smooth

PARTS = ('corpus cavernosum of penis', 'corpus spongiosum of penis', 'glans penis')
# Depth and height along the border between the two kinds of erectile tissue in the source, from the root to the tip.
SOURCE = np.array([[-85, 765], [-100, 769.5], [-120, 773], [-135, 777.8], [-148, 780.5], [-160, 778], [-170, 770.5], [-180, 755], [-185, 740], [-187, 726.7], [-186, 714], [-184, 707]], float)
# How far along the source that is, in mm, where it goes, and the size of the cut there. The root lies in front of the bowel, and the rest in the middle of the skin.
GOAL = np.array([[0, -127, 810.5, 0.95], [16, -140, 814, 0.95], [36, -157, 819, 1], [52, -170, 822.5, 1], [66, -183, 824, 1], [79, -196, 822.5, 1], [98, -215, 818, 0.98],
                 [108, -224.5, 813, 0.96], [118, -232.5, 805.5, 0.94], [128, -239, 796.5, 0.92], [138, -243.5, 787, 0.9], [150, -246.5, 774.5, 0.9], [157, -247.5, 767.5, 0.88]])

DRAWN = dict(length=6.1, girth=8.7, base=0.77, tip=1.07, angles=[14, 29, 43, 57, 71, 86, 90], foreskin=[0, 0, 0, 0, 0], hood=0.79, scale=1.29)
LOWER = 8.0  # how far the root goes down under the prostate, in mm


def fine(points, along):
    """A smooth line through these points: its places and directions every 0.25 mm."""
    s = np.arange(along[0], along[-1], 0.25)
    from scipy.interpolate import make_smoothing_spline
    places = np.stack([make_smoothing_spline(along, points[:, k], lam=20)(s) for k in range(points.shape[1])], 1)
    way = np.gradient(places, axis=0)
    return s, places, way / np.linalg.norm(way, axis=1)[:, None]


@lru_cache
def lines():
    length = np.append(0, np.cumsum(np.hypot(*np.diff(SOURCE, axis=0).T)))
    return fine(SOURCE, length), fine(GOAL[:, 1:3], GOAL[:, 0])


def flat(points):
    """Where points of the source lie: how far along the line, and how far above it."""
    s, places, way = lines()[0]
    near = cKDTree(places).query(points[:, 1:])[1]
    off = points[:, 1:] - places[near]
    past = (off * way[near]).sum(1)
    # Beyond either end the line goes straight on.
    return s[near] + np.where((near == 0) | (near == len(s) - 1), past, 0), off[:, 0] * way[near, 1] - off[:, 1] * way[near, 0]


def swept(x, along, above):
    s, places, way = lines()[1]
    pick = lambda values: np.stack([np.interp(along, s, values[:, k]) for k in (0, 1)], 1)
    size = PchipInterpolator(GOAL[:, 0], GOAL[:, 3])(np.clip(along, GOAL[0, 0], GOAL[-1, 0]))
    place, way = pick(places), pick(way)
    way /= np.linalg.norm(way, axis=1)[:, None]
    past = np.minimum(along - s[0], 0) + np.maximum(along - s[-1], 0)
    return np.stack([x * size, place[:, 0] + above * size * way[:, 1] + past * way[:, 0], place[:, 1] - above * size * way[:, 0] + past * way[:, 1]], 1)


@lru_cache
def urethra():
    """The middle of the source's urethra and of the tissue around it, above the line, for each place along it."""
    from parts import named, raw
    out = []
    marks = np.arange(24.0, 156, 6)
    for name in ('urethra', 'corpus spongiosum of penis'):
        along, above = flat(np.concatenate([raw(f).reshape(-1, 3) for f in named(name)]).astype(float))
        near = [above[(np.abs(along - m) < 5) & (above < 5)] for m in marks]
        middle = np.array([(n.min() + n.max()) / 2 if len(n) else np.nan for n in near])
        good = np.isfinite(middle)
        out.append(np.interp(marks, marks[good], middle[good]))
    return marks, *out


TURNS = np.radians(np.arange(0, 360, 15))
THICK = 0.6  # the share of the length of the glans that lies in front of the tissue of the shaft
COVER = 1.8  # how thick the skin and the tissue under it are along the shaft, in mm of the model. At rest that is about 1.5 mm.
# The slit at the tip of the model leads inward along this line: to the side, depth and height, in mm of the model.
MEATUS = np.array([[0, -287, 952.1], [0, -285.5, 951.7], [0, -279, 950.5], [0, -273, 948.7]])
SLIT = np.array([0.8, 2.6])  # half the width and half the height of that slit
WALL = 1.3  # how far the glans lies under its skin, in mm of the model


def polar(points):
    from follow import model
    side = points[:, [0, 2]] - [0, model()[1][-1, 2] + 2.1]
    return np.arctan2(side[:, 1], side[:, 0]), np.linalg.norm(side, axis=1)


def at(table, angle, column=None):
    """Reads a table with a row for each direction, between its rows and columns."""
    from scipy.ndimage import map_coordinates
    row = angle % (2 * np.pi) / TURNS[1]
    table = np.concatenate([table, table[:1]])
    return np.interp(row, np.arange(len(table)), table) if column is None else map_coordinates(table, [row, np.clip(column, 0, table.shape[1] - 1)], order=1)


def even(table):
    for _ in range(2):
        table = (np.roll(table, 1, 0) + 2 * table + np.roll(table, -1, 0)) / 4
    return table


def outline(points, place, places, wide):
    """How far from the middle these points reach, for each direction and place."""
    angle, radius = polar(points)
    table = np.full((len(TURNS), len(places)), np.nan)
    for i, t in enumerate(TURNS):
        near = np.abs((angle - t + np.pi) % (2 * np.pi) - np.pi) < np.radians(12)
        for k, p in enumerate(places):
            some = near & (np.abs(place - p) < wide)
            if some.any():
                table[i, k] = radius[some].max()
    # Gaps take the value of the closest spot that has one.
    from scipy.ndimage import distance_transform_edt
    return even(table[tuple(distance_transform_edt(np.isnan(np.tile(table, (3, 1))), return_distances=False, return_indices=True)[:, len(TURNS):2 * len(TURNS)] % np.array([len(TURNS), 10 ** 6])[:, None, None])])


def edge(points):
    angle, _ = polar(points)
    return even(np.array([points[np.abs((angle - t + np.pi) % (2 * np.pi) - np.pi) < np.radians(12), 1].max() for t in TURNS]))


@lru_cache
def caps():
    """The glans of the model and that of the source, both with the shaft straight."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    from parts import named, raw
    import resting
    data = np.load(resting.ROOT / '.cache/Jason/jason.npz')
    rows = data['body_material'] == data['body_materials'].tolist().index('Jason Penis')
    quads, uv = data['body_quads'][rows], data['body_uv Dicktator UVs v2'][data['body_maps'][rows]]
    # The glans has a patch of its own in the picture of the skin. It is the one that holds the point furthest forward.
    _, spot = np.unique(np.round(uv.reshape(-1, 2) * 20000).astype(int), axis=0, return_inverse=True)
    spot = spot.reshape(-1, 4)
    sides = np.concatenate([spot[:, [0, 1]], spot[:, [1, 2]], spot[:, [2, 3]]])
    patch = connected_components(coo_matrix((np.ones(len(sides)), sides.T), (spot.max() + 1,) * 2), directed=False)[1][spot[:, 0]]
    front = data['body_points'][quads].mean(1)[:, 1].argmin()
    skin = data['body_points'][np.unique(quads[patch == patch[front]])].astype(float)
    tip = skin[:, 1].min() + WALL
    # Its rim is a little in front of the groove. Underneath, the skin of the glans is too short to hold the organ, so there it goes on behind it.
    back = np.maximum(edge(skin) - 3.5, tip + 18)
    depth = np.arange(tip - 4, back.max() + 6, 2.0)
    own = straight(drawn('glans penis', np.concatenate([raw(f).reshape(-1, 3) for f in named('glans penis')]).astype(float)))
    own_tip, own_back = own[:, 1].min(), edge(own)
    share = (own[:, 1] - own_tip) / (at(own_back, polar(own)[0]) - own_tip)
    return tip, back, depth, outline(skin, skin[:, 1], depth, 3), own_tip, own_back, outline(own, share, np.linspace(0, 1, 21), 0.06)


def straight(points):
    import follow
    import jason
    return follow.model()[1][0] + (follow.in_source(points, DRAWN, None, jason.placed()[1]['shaft1']) - jason.placed()[1]['shaft1']) * (1864.743 / 1656)


def hollow(points):
    """Which corners of the glans, with the shaft straight, face its hollow: 1 there, and 0 on its outside. It is a thin shell in the source."""
    from follow import model
    from mesh import normals_of
    _, first, index = np.unique(np.round(points, 4), axis=0, return_index=True, return_inverse=True)
    spots, faces = points[first], index.reshape(-1, 3)
    normals = normals_of(spots, np.concatenate([faces, faces[:, 2:]], 1))
    a, b, c = (spots[faces[:, k]] - spots.mean(0) for k in range(3))
    normals *= np.sign(np.einsum('ij,ij->i', a, np.cross(b, c)).sum())
    middle = np.stack([0 * spots[:, 0], np.maximum(spots[:, 1], spots[:, 1].min() + 22), 0 * spots[:, 0] + model()[1][-1, 2] + 2.1], 1)
    out = (spots - middle) / np.maximum(np.linalg.norm(spots - middle, axis=1), 1e-6)[:, None]
    return smooth(0.1, -0.3, (normals * out).sum(1))[index.ravel()]


def capped(points, inner):
    """Fits the glans to the skin of the model's own, with the shaft straight. What lies in it and behind it goes along, less and less toward the root.

    `inner` is 1 for the tissue of the shaft and the hollow of the glans around it. Those end further back, so the glans stays thick."""
    tip, back, depth, reach, own_tip, own_back, own_reach = caps()
    angle, radius = polar(points)
    out = np.clip(radius / 14, 0, 1)
    lean = lambda edges: edges.mean() + (at(edges, angle) - edges.mean()) * out
    here, there = lean(own_back), lean(back)
    share = (points[:, 1] - own_tip) / (here - own_tip)
    y = np.where(share < 1, tip + (share + THICK * inner * (1 - share)) * (there - tip), points[:, 1] + (there - here) * smooth(-112, here, points[:, 1]))
    limit = at(reach, angle, (np.minimum(y, there) - depth[0]) / 2) - WALL
    grow = limit / np.maximum(at(own_reach, angle, np.clip(share, 0, 1) * 20), 4)
    grow = 1 + (np.clip(grow, 0.6, 2.2) - 1) * (1 - 0.8 * inner) * smooth(26, 0, points[:, 1] - here)
    from follow import model
    center = model()[1][-1, 2] + 2.1
    return np.stack([points[:, 0] * grow, y, center + (points[:, 2] - center) * grow], 1)


@lru_cache
def room():
    """How far the skin of the shaft and the tissue in it reach from the middle, with the shaft straight, and the middle of the urethra."""
    from parts import named, raw
    import follow
    import resting
    points, _, share, _ = follow.model()
    data = np.load(resting.ROOT / '.cache/Jason/jason.npz')
    own = np.unique(resting.own_quads(data))
    skin = points[own][share[own].sum(1) > 0.98]
    depth = np.arange(-284.0, -108, 4)
    source = lambda n: np.concatenate([raw(f).reshape(-1, 3) for f in named(n)]).astype(float)
    line_up = lambda n, inner: (lambda p: capped(p, np.full(len(p), inner)))(straight(drawn(n, source(n))))
    # Long triangles leave gaps between their corners, so points along their sides count as well.
    core = np.concatenate([line_up(n, 1.0) for n in PARTS[:2]]).reshape(-1, 3, 3)
    core = np.concatenate([core * (1 - t) + np.roll(core, 1, 1) * t for t in (0, 0.25, 0.5, 0.75)]).reshape(-1, 3)
    tube = line_up('urethra', 0.0)
    tube = tube[tube[:, 1] < -105]
    middle = np.array([(n.min(0) + n.max(0))[[0, 2]] / 2 for n in (tube[np.abs(tube[:, 1] - y) < 5] for y in depth)])
    from scipy.ndimage import gaussian_filter1d
    calm = lambda table: gaussian_filter1d(table, 1.5, axis=1)
    return depth, calm(outline(skin, skin[:, 1], depth, 4)), calm(outline(core, core[:, 1], depth, 4)), gaussian_filter1d(middle, 1, axis=0)


def widened(points):
    """Lets the tissue of the shaft fill its skin. Under the rim of the glans it stays narrow."""
    from follow import model
    depth, skin, core, _ = room()
    angle, _ = polar(points)
    column = (points[:, 1] - depth[0]) / 4
    grow = np.clip((at(skin, angle, column) - COVER) / at(core, angle, column), 1, 2.6)
    behind = points[:, 1] - at(caps()[1], angle)
    grow = 1 + (grow - 1) * smooth(-1, 6, behind) * smooth(-98, -142, points[:, 1])
    center = model()[1][-1, 2] + 2.1
    return np.stack([points[:, 0] * grow, points[:, 1], center + (points[:, 2] - center) * grow], 1)


def finished(name, points, inner):
    """All the steps with the shaft straight."""
    points = capped(points, inner)
    depth, _, _, middle = room()
    y = points[:, 1]
    tube = np.stack([np.interp(y, depth, middle[:, k]) for k in (0, 1)], 1)
    # The channel through the glans moves over to the slit in the skin, and what lies further to the side stays.
    slit = np.stack([np.interp(y, MEATUS[:, 1], MEATUS[:, k]) for k in (0, 2)], 1)
    share = np.ones(len(y)) if name == 'urethra' else smooth(12, 3, np.linalg.norm(points[:, [0, 2]] - tube, axis=1))
    points[:, [0, 2]] += (slit - tube) * (share * smooth(-246, -270, y))[:, None]
    if name == 'glans penis':
        return points  # it has been fitted to its own skin already
    if name != 'urethra':
        return widened(points)
    # The urethra keeps its width, so only its middle goes along.
    heart = np.stack([tube[:, 0], y, tube[:, 1]], 1)
    points = points + (widened(heart) - heart) * smooth(-270, -246, y)[:, None]
    # In the glans it turns into the slit: narrow and upright. It ends a little inside the lips.
    share = smooth(-268, -278, y)[:, None]
    round_ = np.quantile(np.linalg.norm(points[(y < -262)][:, [0, 2]] - slit[y < -262], axis=1), 0.9)
    points[:, [0, 2]] = slit * share + points[:, [0, 2]] * (1 - share) + (points[:, [0, 2]] - slit) * share * (0.8 * SLIT / round_)
    points[:, 1] = np.where(y < -279, -279 + 0.4 * (y + 279), y)
    return points


def place(name, points):
    import erectile
    import follow
    import jason
    import resting
    from place import tuck
    first, start = jason.placed()[1]['shaft1'], follow.model()[1][0]
    now = resting.chosen()
    goal = now
    bent = lambda p: follow.in_source(first + (p - start) * (1656 / 1864.743), None, goal, first)
    if name in PARTS:
        # These are built anew, so the triangles of the source do not count.
        spots, index = np.unique(np.round(erectile.solids()[name].reshape(-1, 3), 4), axis=0, return_inverse=True)
        # The foreskin presses on the glans at rest, so the same step as in presets.py eases it back under its skin.
        settled = follow.seated(follow.follow(spots, None, goal), erectile.rested())
        return tuck(first + (settled - start) * (1656 / 1864.743), 0.9, 1.3)[index.ravel()]
    out = drawn(name, points)
    fitted = bent(finished(name, straight(out), np.zeros(len(out))))
    # The root stays as it is.
    share = smooth(-190, -205, out[:, 1])[:, None]
    rest = out if goal == DRAWN else follow.in_source(out, DRAWN, goal, first)
    return tuck(share * fitted + (1 - share) * rest, 0.4, 1.5)


@lru_cache
def reference_depth():
    """The source curve is defined in DRAWN coordinates, before the pelvis changes shape."""
    from parts import CACHE
    if not (CACHE / 'reference.npy').exists():
        return None
    return tuple(np.load(CACHE / file, mmap_mode='r') for file in ('reference.npy', 'slope.npy'))


def drawn(name, points):
    """Where a part goes in the shape that the line was drawn in."""
    import outlet
    from place import tuck, warp
    along, above = flat(points)
    if name == 'urethra':
        # In the source it hangs out of the tissue around it halfway, and it goes on past the tip.
        marks, own, around = urethra()
        inner = smooth(8, 30, along) * (above < 6)
        above = above + inner * (np.interp(along, marks, around) - np.interp(along, marks, own))
        end = along.max()
        along = np.where(along > 130, 130 + (along - 130) * (158 - 130) / (end - 130), along)
        body = outlet.around(outlet.forward(warp('trunk')(points)))
        # From the prostate down to the root it moves with the prostate.
        share = np.where(along > 30, 1, smooth(8, -4, above) * smooth(-2, 14, along))
    elif 'cavernosum' in name:
        body, share = warp('trunk')(points), smooth(2, 42, along)
    else:
        body, share = points, np.ones(len(points))
    out = share[:, None] * swept(points[:, 0], along, above) + (1 - share[:, None]) * body
    # The prostate has moved forward to make room for the bowel, so the root goes down to lie under it. Its sides stay on the pubic bones.
    down = smooth(28, 17, np.abs(out[:, 0])) * smooth(-172, -148, out[:, 1])
    if name == 'urethra':
        down = down * smooth(822, 810, out[:, 2])
    out = out - np.stack([0 * down, 0 * down, LOWER * down], 1)
    return tuck(out, 2.0, 5.0, reference=reference_depth())
