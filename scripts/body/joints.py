"""The joints: ligaments, the two pads in each knee, and the smooth cartilage on the ends of the bones.

A ligament is a band between two places on two bones. It lies on the bones in between. The cartilage is the thin layer of a bone's surface that faces another bone closely."""
import numpy as np
from scipy import ndimage as ndi

from net import NTH, SPINE, WORD, bone, canal, in_canal
import truth
from solids import LOW, STEP
from ways import BONES, Room, ease, resample, solids, sweep

L, C = 'ligaments', 'cartilage'


def on(name, side, guess):
    """The place on a bone that is closest to a guess."""
    p = bone(name, side)
    return p[np.linalg.norm(p - guess, axis=1).argmin()]


class Around:
    """How far away bone is, near one joint, in 1 mm steps."""

    def __init__(self, low, high, side):
        flip = np.array([side, 1, 1])
        a, b = np.array(low) * flip, np.array(high) * flip
        self.side, self.room = side, Room(np.minimum(a, b), np.maximum(a, b))
        self.away = ndi.gaussian_filter(self.room.away(lambda n, k: k in BONES and k != 'teeth'), 0.8)
        self.slope = np.stack(np.gradient(self.away))

    def look(self, field, p):
        return ndi.map_coordinates(field, (p * [self.side, 1, 1] - self.room.low).T - 0.5, order=1, mode='nearest')

    def out(self, p, soft=0.0):
        n = np.stack([self.look(s, p) for s in self.slope], 1) * [self.side, 1, 1]
        return n / np.maximum(1e-6, np.linalg.norm(n, axis=1))[:, None]

    def band(self, title, stops, wide, thick=1.2, twist=None):
        """A band past the given stops. It keeps clear of the bones between its ends, and lies flat on them."""
        line = resample(np.array(stops, float), 1.5)
        for _ in range(40):
            d = self.look(self.away, line)
            push = np.clip(thick + 0.3 - d, 0, 1.0)
            push[[0, -1]] *= 0.3
            line = line + self.out(line) * push[:, None]
            line[1:-1] = 0.6 * line[1:-1] + 0.2 * (line[:-2] + line[2:])
        n = self.out(line)
        for _ in range(12):
            n[1:-1] = (n[:-2] + n[1:-1] + n[2:]) / 3
        if twist is not None:
            n = np.tile(np.array(twist, float), (len(line), 1))
        flip = [self.side, 1, 1]
        # The ends spread out a little where they grow into the bone.
        spread = np.asarray(wide, float) if np.ndim(wide) else wide * np.array([1.15, 1.0, 0.92, 1.0, 1.15])
        return (L, f'{WORD[self.side]} {title}', sweep(line * flip, spread / 2, thick * np.array([0.8, 1, 1, 1, 0.8]), up=n * flip, around=12, step=2.5))


def cartilage(room, title, name, others, thick, reach, side):
    """The surface of one bone where another one is near."""
    mine = room.away(lambda n, k: n == name)
    theirs = room.away(lambda n, k: n in others)
    near = ndi.gaussian_filter((theirs < reach).astype(float), 1.2)
    # It ends in the middle of the gap, so that it never cuts into the cartilage on the other side.
    layer = np.maximum(mine - np.minimum(thick, np.maximum(0.4, 0.5 * (mine + theirs) - 0.1)), -(mine + 1.0))
    return C, title, room.mesh(np.maximum(layer, 3 * (0.5 - near)), 0.5, whole=False)


def knee(side):
    w = WORD[side]
    a = Around([38, -146, 360], [132, -48, 500], side)
    f, t, b, p = 'SIDE femur', 'SIDE tibia', 'SIDE fibula', 'SIDE patella'
    low = bone(p, side)
    tip, top = low[low[:, 2].argmin()], low[low[:, 2].argmax()]
    shin = bone(t, side)
    bump = shin[(np.abs(shin[:, 2] - 398) < 5) & (np.abs(shin[:, 0] - 88) < 12)]
    bump = bump[bump[:, 1].argmin()]
    head = bone(b, side)
    head = head[head[:, 2] > head[:, 2].max() - 4].mean(0)
    out = [a.band('patellar ligament', [tip + [0, 0, 3], (tip + bump) / 2 + [0, -3, 0], bump], [23, 21, 19, 17], 2.6, twist=[0, -1.0, 0.1]),
           a.band('medial collateral ligament', [on(f, side, [44, -86, 470]), on(t, side, [54, -92, 424]) + [-3, 0, 0], on(t, side, [66, -100, 382])], [11, 12, 12, 10], 1.3),
           a.band('lateral collateral ligament', [on(f, side, [120, -86, 466]), [121, -82, 440], head + [3, -1, 0]], 5.5, 2.0)]
    middle = 82.0
    out += [a.band('anterior cruciate ligament', [on(f, side, [middle + 9, -76, 457]), [middle + 4, -86, 446], on(t, side, [middle, -98, 436])], 8, 2.8),
            a.band('posterior cruciate ligament', [on(f, side, [middle - 9, -92, 455]), [middle - 4, -80, 445], on(t, side, [middle, -66, 428])], 9, 3.0)]
    room = Room(*sorted_box([44, -128, 416], [122, -56, 482], side), 1.0)
    femur, tibia = f.replace('SIDE', w), t.replace('SIDE', w)
    df, dt = room.away(lambda n, k: n == femur), room.away(lambda n, k: n == tibia)
    q = room.points * [side, 1, 1]
    # Each pad is a wedge that fills the rim of the joint, where the round bone rises away from the flat one.
    shinbone = shin[(shin[:, 2] > 418) & (shin[:, 2] < 440)]
    x0, x1 = shinbone[:, 0].min(), shinbone[:, 0].max()
    split = (x0 + x1) / 2
    # The height of the flat top of the shin at each place, carried on past its rim.
    upright = np.where(dt < 0, q[..., 2], -np.inf).max(2)
    bare = ~(upright > 420)
    floor = upright[tuple(ndi.distance_transform_edt(bare, return_distances=False, return_indices=True))][..., None]
    y0, y1 = shinbone[:, 1].min(), shinbone[:, 1].max()
    for title, cx, rx, ry, opens in (('medial meniscus', (x0 + split) / 2 + 1, (split - x0) / 2 + 1, (y1 - y0) / 2 - 1, 1), ('lateral meniscus', (x1 + split) / 2 - 1, (x1 - split) / 2 + 1, (y1 - y0) / 2 - 4, -1)):
        cy = (y0 + y1) / 2
        u, v = (q[..., 0] - cx) / rx, (q[..., 1] - cy) / ry
        r = np.hypot(u, v)
        ring = np.maximum(r - 1.0, 0.52 - r) * min(rx, ry)
        gap = np.maximum(0.9 - df, 0.9 - dt)
        flat = np.maximum(dt - 7.5, floor - 1.0 - q[..., 2])
        open_ = (u * opens - 0.55) * rx
        field = np.maximum(np.maximum(ring, gap), np.maximum(flat, np.where(np.abs(v) < 0.75, open_, -5)))
        out.append((C, f'{w} {title}', room.mesh(field, 0.6)))
    patella = p.replace('SIDE', w)
    whole = Room(*sorted_box([42, -140, 416], [124, -54, 484], side), 1.0)
    out += [cartilage(whole, f'{w} femoral cartilage of knee', femur, (tibia, patella), 2.0, 9, side), cartilage(whole, f'{w} tibial cartilage of knee', tibia, (femur,), 1.8, 8, side),
            cartilage(whole, f'{w} patellar cartilage', patella, (femur,), 2.2, 9, side)]
    return out


def sorted_box(low, high, side):
    a, b = np.array(low, float) * [side, 1, 1], np.array(high, float) * [side, 1, 1]
    return np.minimum(a, b), np.maximum(a, b)


def hip(side):
    w = WORD[side]
    a = Around([0, -185, 780], [140, -30, 985], side)
    h, f, s = 'SIDE hip bone', 'SIDE femur', 'sacrum'
    ball = bone(f, side)
    # The ball is round, so its innermost points say how high and how far back its middle is.
    ball = ball[(ball[:, 2] > 800) & (ball[:, 0] < ball[ball[:, 2] > 800][:, 0].min() + 5)]
    c = ball.mean(0) * [0, 1, 1] + [ball[:, 0].min() + 22, 0, 0]
    spine = on(h, side, [100, -150, 905])
    line = lambda guess: on(f, side, guess)
    out = [a.band('iliofemoral ligament', [on(h, side, c + [10, -14, 34]), c + [14, -26, 6], line([106, -120, 812])], [14, 20, 22, 20], 2.4),
           a.band('iliofemoral ligament (upper part)', [on(h, side, c + [14, -10, 34]), c + [26, -18, 14], line([112, -112, 830])], [12, 15, 15, 14], 2.2),
           a.band('pubofemoral ligament', [on(h, side, c + [-18, -26, 6]), c + [4, -24, -18], line([98, -112, 800])], [12, 14, 12], 1.8),
           a.band('ischiofemoral ligament', [on(h, side, c + [-2, 28, -8]), c + [18, 24, 2], line([108, -92, 832])], [16, 18, 14], 2.0)]
    hipbone = bone(h, side)
    tuber = hipbone[hipbone[:, 2].argmin()] + [0, 0, 6]
    # The spine of the seat bone is the innermost point of the back edge.
    back = hipbone[(hipbone[:, 1] > -92) & (hipbone[:, 2] > 832) & (hipbone[:, 2] < 872)]
    thorn = back[back[:, 0].argmin()]
    edge = lambda z, x: on(s, side, [x, -50, z])
    out += [a.band('sacrotuberous ligament', [edge(872, 32), (edge(872, 32) + tuber) / 2 + [0, 6, 0], tuber], [26, 13, 12, 18], 1.8),
            a.band('sacrospinous ligament', [edge(858, 26), thorn], [22, 14, 8], 1.4),
            a.band('iliolumbar ligament', [on('fifth lumbar vertebra', side, [40, -80, 962]), on(h, side, [66, -70, 966])], 9, 1.6)]
    for n, (z, y) in enumerate(((930, -50), (912, -46), (894, -46))):
        out.append(a.band('posterior sacroiliac ligament', [on(s, side, [22, y, z - 6]), on(h, side, [50, y - 8, z + 6])], 12, 1.8))
    for z in (935, 915, 895):
        out.append(a.band('anterior sacroiliac ligament', [on(s, side, [38, -90, z]), on(h, side, [58, -88, z + 2])], 14, 1.2))
    joined = {}
    for k, t, m in out:
        joined.setdefault((k, t), []).append(m)
    out = [(k, t, np.concatenate(m)) for (k, t), m in joined.items()]
    room = Room(*sorted_box(c - 34, c + 34, side), 1.0)
    femur, hip_ = f.replace('SIDE', w), h.replace('SIDE', w)
    out += [cartilage(room, f'{w} cartilage of femoral head', femur, (hip_,), 2.0, 9, side), cartilage(room, f'{w} cartilage of hip socket', hip_, (femur,), 1.8, 6, side)]
    return out


def shoulder(side):
    w = WORD[side]
    a = Around([0, -135, 1230], [185, -20, 1350], side)
    h, s, c = 'SIDE humerus', 'SIDE scapula', 'SIDE clavicle'
    ball = bone(h, side)
    ball = ball[ball[:, 2] > 1290]
    m = (ball.min(0) + ball.max(0)) / 2
    blade = bone(s, side)
    hook = blade[(blade[:, 0] > 90)]
    hook = hook[hook[:, 1].argmin()]
    roof = blade[blade[:, 0].argmax()]
    outer = bone(c, side)
    outer = outer[outer[:, 0].argmax()]
    cup = lambda off: on(s, side, m + off)
    out = [a.band('coracoacromial ligament', [hook, roof], [12, 9, 8, 10], 1.4),
           a.band('acromioclavicular ligament', [on(c, side, outer + [-6, 0, 5]), on(s, side, roof + [-4, 0, 4])], 11, 1.4),
           a.band('coracoclavicular ligament', [on(s, side, hook + [-8, 14, 6]), on(c, side, hook + [-12, 18, 26])], 9, 1.8),
           a.band('coracoclavicular ligament', [on(s, side, hook + [-2, 10, 6]), on(c, side, hook + [2, 14, 24])], 9, 1.6),
           a.band('coracohumeral ligament', [hook + [2, 5, 3], m + [2, -16, 14], on(h, side, m + [17, -12, 8])], 11, 1.6),
           a.band('glenohumeral ligaments', [cup([-20, -10, 12]), m + [-6, -19, 6], on(h, side, m + [8, -18, -4])], 9, 1.5),
           a.band('glenohumeral ligaments', [cup([-20, -12, 0]), m + [-6, -20, -6], on(h, side, m + [6, -18, -14])], 10, 1.5),
           a.band('glenohumeral ligaments', [cup([-20, -6, -14]), m + [-6, -8, -22], on(h, side, m + [4, -4, -26])], 14, 1.5),
           a.band('sternoclavicular ligament', [on(c, side, [12, -122, 1310]), on('manubrium', side, [8, -130, 1300])], 12, 1.4),
           a.band('costoclavicular ligament', [on(c, side, [26, -116, 1302]), on('SIDE first rib', side, [26, -112, 1306])], 9, 1.6)]
    out = merged(out)
    room = Room(*sorted_box(m - 32, m + 32, side), 1.0)
    arm, blade = h.replace('SIDE', w), s.replace('SIDE', w)
    out += [cartilage(room, f'{w} cartilage of humeral head', arm, (blade,), 1.8, 12, side), cartilage(room, f'{w} cartilage of shoulder socket', blade, (arm,), 1.8, 7, side)]
    return out


def merged(parts):
    joined = {}
    for k, t, m in parts:
        joined.setdefault((k, t), []).append(m)
    return [(k, t, np.concatenate(m)) for (k, t), m in joined.items()]


def elbow(side):
    w = WORD[side]
    a = Around([150, -110, 1015], [230, -35, 1110], side)
    h, r, u = 'SIDE humerus', 'SIDE radius', 'SIDE ulna'
    out = [a.band('ulnar collateral ligament', [on(h, side, [168, -62, 1068]), on(u, side, [184, -74, 1048])], [8, 11, 12], 1.5),
           a.band('ulnar collateral ligament', [on(h, side, [168, -60, 1068]), on(u, side, [183, -54, 1062])], [7, 10, 11], 1.4),
           a.band('radial collateral ligament', [on(h, side, [212, -62, 1072]), on(r, side, [212, -68, 1052]) + [2, 0, 0], on(u, side, [206, -58, 1040])], [6, 9, 9], 1.5)]
    # A ring that holds the head of the radius, open toward the ulna.
    p = bone(r, side)
    head = p[np.abs(p[:, 2] - (p[:, 2].max() - 10)) < 3]
    mid = (head.min(0) + head.max(0)) / 2
    toward = bone(u, side)
    toward = toward[np.abs(toward[:, 2] - mid[2]) < 4].mean(0) - mid
    start = np.arctan2(toward[1], toward[0])
    wide = np.ptp(head[:, :2], axis=0).mean() / 2 + 1.4
    ring = [mid + [wide * np.cos(start + t), wide * np.sin(start + t), 0] for t in np.linspace(0.7, 2 * np.pi - 0.7, 14)]
    up = np.array([(q - mid) / wide for q in ring])
    out.append((L, f'{w} annular ligament of radius', sweep(np.array(ring) * [side, 1, 1], 4.0, 1.1, up=up * [side, 1, 1], around=12, step=2)))
    out = merged(out)
    room = Room(*sorted_box([158, -86, 1036], [222, -40, 1090], side), 1.0)
    arm, rad, uln = (n.replace('SIDE', w) for n in (h, r, u))
    out += [cartilage(room, f'{w} cartilage of humerus at elbow', arm, (rad, uln), 1.4, 4, side), cartilage(room, f'{w} cartilage of radius at elbow', rad, (arm,), 1.3, 4, side), cartilage(room, f'{w} cartilage of ulna at elbow', uln, (arm,), 1.3, 4, side)]
    return out


def wrist(side):
    w = WORD[side]
    a = Around([232, -180, 770], [300, -85, 880], side)
    n = lambda x: f'SIDE {x}'
    b = lambda title, one, p, two, q, wide, thick=1.0: a.band(title, [on(n(one), side, p), (np.array(p) + q) / 2, on(n(two), side, q)], wide, thick)
    out = [b('palmar radiocarpal ligament', 'radius', [248, -138, 854], 'capitate', [254, -126, 836], 8), b('palmar radiocarpal ligament', 'radius', [250, -130, 854], 'lunate', [253, -115, 846], 7),
           b('palmar ulnocarpal ligament', 'ulna', [256, -112, 854], 'triquetral', [255, -109, 838], 7), b('dorsal radiocarpal ligament', 'radius', [268, -128, 856], 'triquetral', [271, -110, 842], 9),
           b('radial collateral ligament of wrist', 'radius', [258, -146, 852], 'scaphoid', [260, -142, 846], 6), b('ulnar collateral ligament of wrist', 'ulna', [264, -104, 854], 'triquetral', [262, -103, 840], 6),
           b('dorsal intercarpal ligament', 'scaphoid', [268, -134, 846], 'triquetral', [271, -110, 840], 7), b('transverse palmar carpal ligaments', 'scaphoid', [253, -134, 844], 'hamate', [254, -112, 836], 7),
           b('pisometacarpal ligament', 'pisiform', [252, -108, 832], 'fifth metacarpal bone', [260, -106, 828], 5)]
    for i in range(1, 4):
        p, q = (bone(n(f'{NTH[j]} metacarpal bone'), side) for j in (i, i + 1))
        low = lambda m: m[m[:, 2] < m[:, 2].min() + 7].mean(0)
        out.append(a.band('deep transverse metacarpal ligament', [on(n(f'{NTH[i]} metacarpal bone'), side, low(p) + [-6, 3, 0]), on(n(f'{NTH[i + 1]} metacarpal bone'), side, low(q) + [-6, -3, 0])], 6, 0.9))
    return merged(out)


def ankle(side):
    w = WORD[side]
    a = Around([62, -190, -6], [165, -15, 130], side)
    n = lambda x: x if 'SIDE' in x else f'SIDE {x}'
    b = lambda title, one, p, two, q, wide, thick=1.3: a.band(title, [on(n(one), side, p), (np.array(p) + q) / 2, on(n(two), side, q)], wide, thick)
    nav, cub = 'navicular bone of SIDE foot', 'SIDE cuboid bone'
    out = [b('deltoid ligament', 'tibia', [72, -62, 60], 'calcaneus', [82, -60, 40], [10, 13, 13]), b('deltoid ligament', 'tibia', [72, -70, 62], nav, [82, -92, 48], [9, 13, 13]), b('deltoid ligament', 'tibia', [73, -56, 62], 'talus', [84, -48, 52], [9, 11, 11]),
           b('anterior talofibular ligament', 'fibula', [110, -66, 52], 'talus', [106, -76, 52], 8), b('calcaneofibular ligament', 'fibula', [112, -56, 44], 'calcaneus', [110, -46, 30], 6, 1.6), b('posterior talofibular ligament', 'fibula', [108, -50, 50], 'talus', [96, -46, 52], 7),
           b('anterior tibiofibular ligament', 'tibia', [102, -80, 80], 'fibula', [110, -68, 66], 11), b('posterior tibiofibular ligament', 'tibia', [98, -48, 78], 'fibula', [108, -48, 64], 11),
           b('plantar calcaneonavicular ligament', 'calcaneus', [88, -76, 34], nav, [88, -92, 40], 12, 1.8), b('bifurcate ligament', 'calcaneus', [106, -84, 42], nav, [106, -94, 48], 7), b('short plantar ligament', 'calcaneus', [102, -66, 16], cub, [112, -86, 22], 13, 1.6),
           b('dorsal tarsal ligaments', 'talus', [96, -90, 58], nav, [98, -98, 56], 14), b('dorsal tarsal ligaments', 'calcaneus', [114, -78, 42], cub, [118, -86, 42], 10)]
    # The band under the skin of the sole, from the heel to the ball of the foot.
    heel = on('SIDE calcaneus', side, [92, -46, 6])
    for i in range(5):
        m = bone(f'SIDE {NTH[i]} metatarsal bone', side)
        toe = m[m[:, 1] < m[:, 1].min() + 8]
        goal = np.array([toe[:, 0].mean(), toe[:, 1].mean(), toe[:, 2].min() - 1.5])
        out.append(a.band('plantar aponeurosis', [heel + [i * 1.5, 0, -1], heel * 0.6 + goal * 0.4 + [0, 0, 1], goal], [5, 7, 8, 9], 1.0, twist=[0, 0, -1.0]))
        if i < 4:
            q = bone(f'SIDE {NTH[i + 1]} metatarsal bone', side)
            q = q[q[:, 1] < q[:, 1].min() + 8].mean(0)
            out.append(a.band('deep transverse metatarsal ligament', [on(f'SIDE {NTH[i]} metatarsal bone', side, toe.mean(0) + [3, 0, -3]), on(f'SIDE {NTH[i + 1]} metatarsal bone', side, q + [-3, 0, -3])], 7, 1.0))
    out = merged(out)
    room = Room(*sorted_box([66, -100, 30], [120, -36, 86], side), 1.0)
    tib, fib, tal, cal = (f'{w} {x}' for x in ('tibia', 'fibula', 'talus', 'calcaneus'))
    out += [cartilage(room, f'{w} cartilage of talus', tal, (tib, fib, cal), 1.3, 4.5, side), cartilage(room, f'{w} cartilage of tibia at ankle', tib, (tal,), 1.3, 4.5, side)]
    return out


def slab(near, far, thick, columns=6):
    """A thin upright sheet in the middle of the body, between two lines with the same number of points."""
    near, far = np.asarray(near, float), np.asarray(far, float)
    t = np.linspace(0, 1, columns)[None, :, None]
    middle = near[:, None] * (1 - t) + far[:, None] * t
    # A little thicker inside than along its edge.
    n, m = middle.shape[:2]
    round_ = np.sqrt(np.sin(np.pi * np.clip(np.linspace(0.06, 0.94, m), 0, 1)))[None] * np.sqrt(np.sin(np.pi * np.linspace(0.06, 0.94, n)))[:, None]
    half = (thick / 2 * (0.45 + 0.55 * round_))[..., None] * [1.0, 0, 0]
    points = np.concatenate([(middle + half).reshape(-1, 3), (middle - half).reshape(-1, 3)])
    i, j = (v.ravel() for v in np.meshgrid(np.arange(n - 1), np.arange(m - 1), indexing='ij'))
    a, b, c, d = i * m + j, i * m + j + 1, (i + 1) * m + j, (i + 1) * m + j + 1
    top = np.concatenate([np.stack([a, b, c], 1), np.stack([b, d, c], 1)])
    ring = np.concatenate([np.arange(m), np.arange(1, n) * m + m - 1, (n - 1) * m + np.arange(m - 2, -1, -1), np.arange(n - 2, 0, -1) * m])
    p, q, k = ring, np.roll(ring, -1), n * m
    faces = np.concatenate([top, top[:, ::-1] + k, np.stack([p, p + k, q], 1), np.stack([q, p + k, q + k], 1)])
    out = points[faces]
    volume = np.einsum('ij,ij->i', out[:, 0], np.cross(out[:, 1], out[:, 2])).sum()
    return out if volume > 0 else out[:, ::-1]


def midline(name, wide=3.0):
    """The part of a bone that lies in the middle of the body."""
    p = bone(name)
    return p[np.abs(p[:, 0]) < wide]


def surface_line(heights, behind=False):
    """The front of the bones and discs of the spine in the middle at each height, or their back, where the canal begins."""
    names = [p[1] for p in solids() if p[2] in ('spine', 'discs') and p[1] != 'sacrum' and 'coccyx' not in p[1]]
    p = np.concatenate([bone(n) for n in names])
    p = p[np.abs(p[:, 0]) < 4]
    sign = -1 if behind else 1
    if behind:
        p = p[p[:, 1] < np.interp(p[:, 2], *canal()) - 1]
    y = np.array([(sign * p[np.abs(p[:, 2] - z) < 2.1, 1]).min(initial=np.inf) for z in heights])
    known = np.isfinite(y)
    y = np.interp(heights, heights[known], y[known])
    # Over the small dents between the bones it goes straight on.
    return sign * np.minimum(ndi.gaussian_filter1d(ndi.minimum_filter1d(y, 3), 1.5), y + 0.4)


def between_spines(upper, lower):
    """The sheet that fills the gap between the spines of two bones."""
    a, b = midline(upper), midline(lower)
    end = min(a[:, 1].max(), b[:, 1].max())
    rows = []
    # From the tips forward, as far as the two spines face each other.
    for y in np.arange(end - 0.5, end - 24, -1.5):
        over, under = a[np.abs(a[:, 1] - y) < 1.1], b[np.abs(b[:, 1] - y) < 1.1]
        if not len(over) or not len(under):
            if rows:
                break
            continue
        top = over[:, 2].min()
        under = under[under[:, 2] < top + 1]
        # In front of the spines the canal opens.
        if y < in_canal(top)[1] + 6:
            break
        if not len(under) or top - under[:, 2].max() > 34:
            if rows:
                break
            continue
        rows.append([y, top + 0.8, min(under[:, 2].max(), top) - 0.8])
    if len(rows) < 3:
        return None
    rows = np.array(rows)
    rows[:, 1:] = ndi.gaussian_filter1d(rows[:, 1:], 1.0, axis=0, mode='nearest')
    side = lambda k: np.stack([0 * rows[:, 0], rows[:, 0], rows[:, k]], 1)
    return slab(side(1), side(2), 1.8, 5)


def nuchal():
    """The sheet in the middle of the back of the neck. In front it grows from the tips of the neck's spines and the lower side of the skull. Its free edge runs from the bump at the back of the skull to the lowest bone of the neck."""
    skull = midline('occipital bone', 4)
    low = skull[skull[:, 2] < 1490]
    bump = low[low[:, 1].argmax()]
    tips = []
    for name in SPINE[:7]:
        p = midline(name, 4)
        q = p[p[:, 1] > p[:, 1].max() - 2]
        tips.append([p[:, 1].max(), q[:, 2].mean()])
    tips = np.array(tips)[::-1]
    # Along the skull from behind the big hole to the bump.
    under = []
    for y in np.arange(tips[-1][0] + 3, bump[1] - 1, 3.0):
        c = skull[np.abs(skull[:, 1] - y) < 1.1]
        if len(c):
            under.append([y, c[:, 2].min()])
    edge = np.concatenate([tips - [0.8, 0], np.array(under) + [0, 0.8], [bump[1:] - [0.8, 0]]])
    line = ndi.gaussian_filter1d(resample(np.concatenate([np.zeros((len(edge), 1)), edge], 1), 2.0), 0.8, axis=0, mode='nearest')
    t = np.append(0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1)))
    t = (t / t[-1])[:, None]
    start, end = np.array([0, tips[0][0] + 1.5, tips[0][1]]), np.array([0, bump[1] + 1.0, bump[2]])
    # The free edge bends in a little, along with the neck.
    free = start + (end - start) * t + np.array([0, -5.0, 0]) * np.sin(np.pi * t)
    # The back of the neck curves in, and the edge stays under its skin.
    body = truth.body()
    column = body[int(-LOW[0] / STEP[0])]
    skin = [LOW[1] + STEP[1] * (np.flatnonzero(column[:, int((z - LOW[2]) / STEP[2])]).max() + 1) for z in free[:, 2]]
    free[:, 1] = np.maximum(np.minimum(free[:, 1], ndi.gaussian_filter1d(np.array(skin), 1.5, mode='nearest') - 5.0), line[:, 1] + 1.0)
    return slab(line, free, 1.6, 9)


def spine():
    """The long bands that run along the whole spine."""
    names = [p[1] for p in solids() if p[2] == 'spine' and p[1] != 'sacrum' and 'coccyx' not in p[1]]
    heights = np.arange(962, 1446, 3.0)
    line = np.stack([0 * heights, surface_line(heights) - 0.8, heights], 1)
    out = [(L, 'Anterior longitudinal ligament', sweep(line, np.interp(heights, [962, 1300, 1446], [10, 8, 5]), 1.0, up=[0, -1.0, 0], around=12, step=3))]
    back = np.stack([0 * heights, surface_line(heights, True) + 0.6, heights], 1)[:-6]
    out.append((L, 'Posterior longitudinal ligament', sweep(back, 4.0, 0.7, up=[0, 1.0, 0], around=10, step=3)))
    tips = []
    for name in names:
        if name in ('atlas',):
            continue
        p = bone(name)
        q = p[np.abs(p[:, 0]) < 7]
        q = q[q[:, 1] > q[:, 1].max() - 3]
        tips.append(q.mean(0) + [0, 1.0, 0])
    tips = np.array(sorted(tips, key=lambda q: q[2]))
    tips[:, 0] *= 0.5
    out.append((L, 'Supraspinous ligament', sweep(ease(tips[tips[:, 2] < 1356], 3), 2.6, 1.3, up=[0, 1.0, 0], around=10)))
    out.append((L, 'Nuchal ligament', nuchal()))
    # The first neck bone has no spine.
    for upper, lower in zip(SPINE[1:-1], SPINE[2:]):
        sheet = between_spines(upper, lower)
        if sheet is not None:
            out.append((L, 'Interspinous ligaments', sheet))
    return merged_plain(out)


def merged_plain(parts):
    return merged(parts)


PARTS = tuple((f, (side,)) for f in (knee, hip, shoulder, elbow, wrist, ankle) for side in (1, -1)) + (spine,)
