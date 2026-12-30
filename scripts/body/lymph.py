"""Her lymph nodes, by the groups that radiation plans name, and the channels that join them.

Each node starts from the usual place of its group and moves to the nearest free spot: outside bones, muscles, vessels and nerves. Places are in mm as on her left side."""
from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi

import extra
from net import WORD, bone, chest_edge, front, solid_points
from solids import LOW
from ways import CELL, SIZE, Net, ground, look, resample, sweep

K = 'lymph'


@lru_cache
def filled():
    """How far each cell is from the vessels, nerves, glands and ligaments that were added, and from the vessels of the source."""
    full = np.zeros(SIZE, bool)
    clouds = [c.mean(1) for g in ('throat', 'net', 'joints') for _, _, c in extra.saved(g)] + [c[:, i] for g in ('throat', 'net', 'joints') for _, _, c in extra.saved(g) for i in range(3)]
    from ways import solids
    clouds += [solid_points(p[1]) for p in solids() if p[2] in ('arteries', 'veins', 'ureters', 'trachea', 'esophagus')]
    for c in clouds:
        i = ((c - LOW) / CELL).astype(int)
        i = i[((i >= 0) & (i < SIZE)).all(1)]
        full[tuple(i.T)] = True
    return (ndi.distance_transform_edt(~full) * CELL).astype(np.float32)


def under(points):
    from place import CELL as WIDE, CORNER, depth
    return ndi.map_coordinates(depth(False)[0], ((points - CORNER) / WIDE - 0.5).T, order=1, mode='nearest')


@lru_cache
def true_skin():
    import truth
    from solids import STEP
    return truth.Field(truth.body(), LOW, STEP)


def along(name, side, heights, off=(0, 0, 0)):
    """Places beside a vessel at the given heights."""
    p = bone(name, side) if not name.startswith('net:') else added(name[4:], side)
    return [p[np.abs(p[:, 2] - z) < 4].mean(0) + off for z in heights]


@lru_cache(None)
def added(title, side):
    title = title.replace('SIDE', WORD[side])
    return next(c for _, t, c in extra.saved('net') if t == title).reshape(-1, 3) * [side, 1, 1]


class Nodes:
    def __init__(self, side):
        self.side, self.net, self.put, self.made = side, Net(side), [], {}
        self.random = np.random.default_rng(11)

    def free(self, guess, size, reach, skin):
        """The best spot near a guess, in true coordinates."""
        g = np.arange(-reach, reach + 1, 1.5)
        q = np.stack(np.meshgrid(g, g, g, indexing='ij'), -1).reshape(-1, 3)
        q = q[np.linalg.norm(q, axis=1) <= reach]
        p = guess + q
        cost = look(ground()[int(skin)], p) + 0.45 * np.linalg.norm(q, axis=1)
        cost += 25 * np.clip(1.6 * size + 1.0 - look(filled(), p), 0, None)
        cost += 20 * np.clip(1.3 * size + 0.8 - look(ground()[2], p), 0, None)
        deep = under(p)
        if 1285 < guess[2] < 1350:
            # The hollow above the collarbone is too fine for the coarse map of her skin.
            deep = np.minimum(deep, true_skin()(p)[0])
        cost += 30 * np.clip(1.2 * size + 2.6 - deep, 0, None)
        for other, r in self.put:
            cost += 8 * np.clip(size + r + 0.8 - np.linalg.norm(p - other, axis=1), 0, None)
        return p[cost.argmin()]

    def group(self, title, places, size=2.4, skin=False, reach=12.0, chain=True, one_side=True):
        """A row of nodes. The size is half the short width of a node."""
        name = f'{WORD[self.side]} {title}' if one_side else title
        spots = []
        for guess in places:
            r = size * self.random.uniform(0.82, 1.2)
            spot = self.free(np.asarray(guess, float) * [self.side, 1, 1], r, reach, skin)
            self.put.append((spot, r * 1.25))
            spots.append((spot, r))
        for i, (spot, r) in enumerate(spots):
            near = [s for s, _ in spots if s is not spot]
            axis = min((s - spot for s in near), key=np.linalg.norm) if near else np.array([0.2, 0.1, 1.0])
            self.made.setdefault(name, []).append(bean(spot, r, axis / np.linalg.norm(axis), self.random))
        if chain:
            for (a, _), (b, _) in zip(spots[:-1], spots[1:]):
                self.join(a, b, skin)
        self.count = len(self.put)
        return [s for s, _ in spots]

    def join(self, a, b, skin=False, r=0.55):
        """A thin channel between two nodes, in true coordinates."""
        flip = [self.side, 1, 1]
        line = self.net.way([a * flip, b * flip], skin) if np.linalg.norm(a - b) > 14 else resample(np.array([a, b]), 2)
        self.made.setdefault(f'{WORD[self.side]} lymph vessels', []).append(sweep(line, r, around=6, step=3.0))

    def parts(self):
        return [(K, t, np.concatenate(m)) for t, m in self.made.items()]


def bean(center, r, axis, random):
    """A small bean, dented on one side where its vessels enter."""
    from skimage import measure
    n = 15
    g = np.linspace(-2.0, 2.0, n)
    q = np.stack(np.meshgrid(g, g, g, indexing='ij'), -1)
    long = random.uniform(1.35, 1.75)
    # The bean bends around the dent.
    y = q[..., 1] - 0.16 * q[..., 2] ** 2
    field = np.sqrt((q[..., 0] / 0.92) ** 2 + y ** 2 + (q[..., 2] / long) ** 2) - 1
    field = np.maximum(field, 0.42 - np.sqrt(q[..., 0] ** 2 + (q[..., 1] + 1.12) ** 2 + (q[..., 2] / 1.2) ** 2))
    points, faces, _, _ = measure.marching_cubes(ndi.gaussian_filter(field, 0.6), 0.0)
    points = (points * (g[1] - g[0]) - 2.0) * r
    side = np.cross(axis, random.normal(size=3))
    side /= np.linalg.norm(side)
    turn = np.stack([side, np.cross(axis, side), axis])
    return (center + points @ turn)[faces]


def region(side):
    n = Nodes(side)
    jug = 'net:SIDE internal jugular vein (upper part)'
    # Head and neck.
    ear = n.group('parotid lymph nodes', [[55, -120, 1474], [53, -106, 1444]], 2.0, True)
    n.group('mastoid lymph nodes', [[52, -80, 1462]], 1.8, True)
    back = n.group('occipital lymph nodes', [[30, -46, 1462], [22, -45, 1454]], 1.8, True)
    chin = n.group('submental lymph nodes', [[6, -154, 1399], [7, -144, 1398]], 1.9, True)
    jaw = n.group('submandibular lymph nodes', [[27, -143, 1404], [35, -131, 1403], [40, -118, 1408]], 2.4, True)
    n.group('retropharyngeal lymph nodes', [[10, -110, 1444]], 1.8)
    upper = n.group('upper jugular lymph nodes', along(jug, side, (1438, 1428, 1418, 1408), [6, -2, 0]), 2.9)
    middle_ = n.group('middle jugular lymph nodes', along(jug, side, (1397, 1387, 1377), [6, -2, 0]), 2.5)
    lower = n.group('lower jugular lymph nodes', along(jug, side, (1367,), [6, -1, 0]) + along('SIDE internal jugular vein', side, (1354, 1342), [6, -1, 0]), 2.4)
    five = n.group('posterior neck lymph nodes', [[46, -74, 1404], [49, -71, 1386], [52, -70, 1368], [54, -72, 1352]], 2.1)
    n.group('central neck lymph nodes', [[4, -114, 1346], [11, -100, 1344], [11, -98, 1332]], 1.9)
    above = n.group('supraclavicular lymph nodes', [[42, -98, 1338], [52, -94, 1338], [62, -90, 1336]], 2.3)
    for a, b in ((chin[-1], jaw[0]), (jaw[-1], upper[1]), (ear[-1], upper[0]), (back[-1], five[0]), (upper[-1], middle_[0]), (middle_[-1], lower[0]), (five[-1], above[1]), (lower[-1], above[0])):
        n.join(a, b)
    # Arm and breast.
    elbow = n.group('cubital lymph nodes', [[168, -76, 1098], [170, -80, 1084]], 1.9, True)
    chest = n.group('pectoral axillary lymph nodes', [[108, -110, 1206], [107, -112, 1224], [105, -112, 1242]], 2.7)
    blade = n.group('subscapular axillary lymph nodes', [[108, -48, 1222], [112, -54, 1240]], 2.6)
    arm = n.group('lateral axillary lymph nodes', [[138, -88, 1246], [130, -90, 1262]], 2.7)
    core = n.group('central axillary lymph nodes', [[112, -76, 1240], [110, -84, 1256], [116, -88, 1270]], 3.2)
    top = n.group('apical axillary lymph nodes', [[98, -98, 1290], [86, -100, 1302]], 2.6)
    n.group('interpectoral lymph nodes', [[90, -120, 1272], [84, -122, 1284]], 1.8)
    for a, b in ((elbow[0], arm[0]), (chest[-1], core[0]), (blade[-1], core[0]), (arm[-1], core[-1]), (core[-1], top[0]), (top[-1], above[-1])):
        n.join(a, b)
    n.group('internal mammary lymph nodes', [chest_edge(z) + [5, 1, 0] for z in (1290, 1270, 1248, 1224)], 1.8)
    # Chest.
    mid = n.group('paratracheal lymph nodes', [[13, -99, 1322], [14, -94, 1306], [14, -90, 1292]], 2.4)
    hilar = n.group('hilar lymph nodes', [[31, -80, 1266], [34, -86, 1252], [36, -76, 1240]], 2.5)
    n.join(hilar[0], mid[-1])
    n.join(mid[0], lower[-1])
    # Belly and pelvis.
    aorta = n.group('para-aortic lymph nodes', [[22, front(z) - 5, z] for z in (1070, 1054, 1038, 1022, 1006, 990)], 2.5)
    common = n.group('common iliac lymph nodes', along('SIDE common iliac artery', side, (972, 958, 944), [8, 2, 0]), 2.5)
    outer = n.group('external iliac lymph nodes', along('SIDE external iliac artery', side, (922, 904, 886, 868), [8, 1, 0]), 2.7)
    inner = n.group('internal iliac lymph nodes', along('SIDE internal iliac artery', side, (928, 917, 908), [5, -4, 0]), 2.2)
    ob = n.group('obturator lymph nodes', [[44, -112, 874], [43, -122, 862]], 2.3)
    s = bone('sacrum')
    face = lambda z: s[(np.abs(s[:, 0]) < 12) & (np.abs(s[:, 2] - z) < 5)][:, 1].min()
    n.group('presacral lymph nodes', [[9, face(z) - 4, z] for z in (916, 900)], 1.8)
    # Groin and leg.
    flat = n.group('superficial inguinal lymph nodes', [[92, -168, 872], [78, -172, 862], [64, -175, 850], [52, -177, 838]], 3.2, True)
    down = n.group('superficial inguinal lymph nodes', [[46, -176, 822], [42, -172, 804]], 3.2, True)
    deep = n.group('deep inguinal lymph nodes', [[36, -160, 834], [36, -156, 818]], 2.4)
    knee = n.group('popliteal lymph nodes', [[80, -54, 462], [90, -52, 446], [82, -56, 432]], 2.1)
    for a, b in ((knee[0], deep[-1]), (flat[-1], down[0]), (flat[-1], deep[0]), (deep[0], outer[-1]), (ob[0], inner[-1]), (inner[0], common[-1]), (outer[0], common[-1]), (common[0], aorta[-1])):
        n.join(a, b)
    print(WORD[side], n.count, 'nodes')
    return n.parts()


def middle():
    n = Nodes(1)
    mean = lambda title, z: added(title, 1)[np.abs(added(title, 1)[:, 2] - z) < 5].mean(0)
    n.group('subcarinal lymph nodes', [[-4, -84, 1264], [5, -84, 1258]], 2.8, one_side=False)
    n.group('aortopulmonary lymph nodes', [[26, -98, 1284], [22, -108, 1290]], 2.3, one_side=False)
    n.group('prevascular lymph nodes', [[-6, -122, 1296], [6, -122, 1300]], 2.0, one_side=False)
    n.group('celiac lymph nodes', [[12, -140, 1090], [-4, -142, 1096], [6, -146, 1082]], 2.3, one_side=False)
    portal = added('Portal vein', 1)
    n.group('hepatic lymph nodes', [portal[np.abs(portal[:, 2] - z) < 5].mean(0) + [5, -4, 0] for z in np.quantile(portal[:, 2], [0.35, 0.75])], 2.2, one_side=False)
    stem = 'Superior mesenteric vein (lower part)'
    n.group('mesenteric lymph nodes', [mean(stem, z) + [d, -4, 0] for z, d in ((1040, 9), (1030, 14), (1020, 7), (1010, 16), (1000, 8), (990, 12), (982, -4))], 1.9, one_side=False, chain=False)
    print('middle', n.count, 'nodes')
    # The main channel: from a small sac in front of the spine, up between the aorta and the azygos vein, to the veins at the root of the left neck.
    jug, sub = bone('SIDE internal jugular vein', 1), bone('SIDE subclavian vein', 1)
    end = (jug[jug[:, 2] < jug[:, 2].min() + 5].mean(0) + sub[sub[:, 0] < sub[:, 0].min() + 6].mean(0)) / 2
    line = [[1, front(z) - 4.5, z] for z in range(1066, 1240, 18)] + [[7, front(1262) - 4, 1262], [13, front(1290) - 5, 1290], [17, -80, 1318], [23, -84, 1338], [27, -90, 1338], end]
    duct = Net(1).run('thoracic duct', line, 1.1, 1.1, K, straight=True)
    sac = [[1, front(z) - 5, z] for z in (1040, 1052, 1066)]
    return [*n.parts(), (K, 'Thoracic duct', np.concatenate([sweep(duct, 1.1), sweep(np.array(sac), [1.2, 2.8, 1.2])]))]


PARTS = ((region, (1,)), (region, (-1,)), middle)
