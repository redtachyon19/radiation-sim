"""Her vessels and nerves outside the trunk, and the ones in the trunk that the source leaves out.

All places are in mm as on her left side: x outward, y backward, z up. The ways between them come from ways.py."""
from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi

import bones
from ways import CELL, Net, curve, ground, nearest, resample, solids, sweep, unpack
from solids import LOW, STEP
from tissues import CORD_END

WORD = {1: 'left', -1: 'right'}
A, V, N = 'arteries', 'veins', 'nerves'
FINGERS = ('thumb', 'index finger', 'middle finger', 'ring finger', 'little finger')
TOES = ('big toe', 'second toe', 'third toe', 'fourth toe', 'little toe')
NTH = ('first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth')
SPINE = ['atlas', 'axis'] + [f'{n} cervical vertebra' for n in NTH[2:7]] + [f'{n} thoracic vertebra' for n in NTH] + [f'{n} lumbar vertebra' for n in NTH[:5]] + ['sacrum']


@lru_cache(None)
def solid_points(name):
    part = next(p for p in solids() if p[1] == name)
    first, mask = unpack(part)
    return LOW + (first + np.argwhere(mask) + 0.5) * STEP


@lru_cache(None)
def bone(name, side=1):
    """The points of one of her bones, as on her left."""
    return solid_points(name.replace('SIDE', WORD[side])) * [side, 1, 1]


def center(name, side, z=None):
    p = bone(name, side)
    if z is not None:
        p = p[np.abs(p[:, 2] - z) < 5]
    return (p.min(0) + p.max(0)) / 2


@lru_cache
def canal():
    """The middle of the canal in her spine, from the neck down to the sacrum."""
    from tissues import carried_canal, height
    found = carried_canal()
    z = LOW[2] + (found[:, 0] + 0.5) * STEP[2]
    z, first = np.unique(z, return_index=True)
    y = ndi.gaussian_filter1d(found[first, 2], 5)
    # In the sacrum it is too small to be found, so it follows the back of the bone.
    s = bone('sacrum')
    low = np.arange(860, z.min() - 8, 8.0)
    back = [s[(np.abs(s[:, 2] - h) < 6) & (np.abs(s[:, 0]) < 14)][:, 1] for h in low]
    known = np.array([len(q) > 0 for q in back])
    back = np.interp(low, low[known], [q.max() for q in back if len(q)]) - 11
    z, y = np.concatenate([low, z]), np.concatenate([back, y])
    # Below the cord the bones themselves show the canal best: it is the first gap behind the body of each one.
    all_ = np.concatenate([solid_points(p[1]) for p in solids() if p[2] in ('spine', 'discs')])
    all_ = all_[np.abs(all_[:, 0]) < 3]
    seen = []
    for h in np.arange(955, 1125, 5.0):
        rows = np.unique(np.round(all_[np.abs(all_[:, 2] - h) < 1.5][:, 1]))
        jumps = np.flatnonzero(np.diff(rows) > 7)
        jumps = [j for j in jumps if rows[j] - rows[0] > 16]
        if jumps:
            seen.append([h, rows[jumps[0]] + min(7.5, (rows[jumps[0] + 1] - rows[jumps[0]]) / 2)])
    seen = np.array(seen)
    share = np.clip((1125 - z) / 20, 0, 1) * np.clip((z - 930) / 25, 0, 1)
    better = ndi.gaussian_filter1d(np.interp(z, seen[:, 0], ndi.median_filter(seen[:, 1], 5)), 2)
    return z, y * (1 - share) + better * share


def in_canal(z, x=0.0):
    return np.array([x, np.interp(z, *canal()), z])


@lru_cache
def gaps():
    """The height at which each pair of nerves leaves the spine, from the first of the neck down to the last of the lower back."""
    middle = []
    for name in SPINE[:-1]:
        p = bone(name)
        body = p[(np.abs(p[:, 0]) < 9) & (p[:, 1] < np.interp(p[:, 2], *canal()) - 5)]
        middle.append(body[:, 2].mean() if len(body) else p[:, 2].mean())
    top = bone('sacrum')[:, 2].max()
    between = [middle[0] + 10] + [(a + b) / 2 for a, b in zip(middle[:-1], middle[1:])] + [(middle[-1] + top) / 2 - 4]
    # The seven neck bones have eight nerves: the first leaves above the first bone.
    return between


def root(level):
    kind, i = level[0], int(level[1:])
    return {'C': i - 1, 'T': i + 7, 'L': i + 19}[kind]


@lru_cache(None)
def rib(n, side):
    """A line along the lower edge of a rib, from the spine to the front, on its inner side."""
    p = bone(f'SIDE {NTH[n]} rib', side)
    hub = np.array([0.0, -105.0])
    angle = np.arctan2(p[:, 0] - 0, p[:, 1] - hub[1])
    out = []
    for a in np.arange(angle.min() + 0.05, angle.max() - 0.03, 0.09):
        q = p[np.abs(angle - a) < 0.07]
        if len(q) < 6:
            continue
        low = q[q[:, 2] < q[:, 2].min() + 4]
        c = low.mean(0)
        inward = np.append(hub - c[:2], 0) / np.linalg.norm(hub - c[:2])
        out.append(c + 1.5 * inward)
    out = np.array(out)
    return ndi.gaussian_filter1d(out, 1.5, axis=0, mode='nearest')


@lru_cache
def holes():
    """The hole in the side of each neck bone through which an artery climbs to the brain."""
    out = {}
    for name in SPINE[:6]:
        part = next(p for p in solids() if p[1] == name)
        first, mask = unpack(part)
        found = []
        for k in range(mask.shape[2]):
            marks, n = ndi.label(ndi.binary_fill_holes(mask[:, :, k]) & ~mask[:, :, k])
            for m in range(1, n + 1):
                q = np.argwhere(marks == m)
                c = LOW + (first + [*q.mean(0), k] + np.array([0.5, 0.5, 0.5])) * STEP
                if 9 < abs(c[0]) < 32 and 4 < len(q) < 120:
                    found.append(c)
        found = np.array(found) if found else np.zeros((0, 3))
        for side in (1, -1):
            mine = found[found[:, 0] * side > 0] if len(found) else found
            if len(mine):
                out[name, side] = np.median(mine, 0) * [side, 1, 1]
            elif name not in ('atlas', 'axis'):
                # Too fine to be found in this bone, so it goes where the others have it: beside the body, a little behind its front.
                p = bone(name)
                out[name, side] = np.array([15.5, p[np.abs(p[:, 0]) < 7][:, 1].min() + 11, p[np.abs(p[:, 0]) < 7][:, 2].mean() + 1])
    return out


def digit(side, n, foot=False):
    """The joints of a finger or toe, which way its soft side faces, and which way is across it."""
    word = (TOES if foot else FINGERS)[n]
    ray = 'metatarsal' if foot else 'metacarpal'
    names = [f'SIDE {NTH[n]} {ray} bone', f'proximal phalanx of SIDE {word}', f'middle phalanx of SIDE {word}', f'distal phalanx of SIDE {word}']
    if n == 0:
        names.pop(2)
    line = []
    for name in names:
        p = bone(name, side)
        mid = p.mean(0)
        axis = np.linalg.svd(p - mid, full_matrices=False)[2][0]
        axis = axis * np.sign(axis @ (np.array([0.2, -1, -0.3]) if foot else np.array([0.0, -0.3, -1])))
        t = (p - mid) @ axis
        line += [mid + axis * t.min() * 0.75, mid + axis * t.max() * 0.75]
    line = np.array(line)
    along = line[-1] - line[1]
    along /= np.linalg.norm(along)
    soft = np.array([0, 0, -1.0]) if foot else np.array([-1.0, 0, 0])
    soft -= along * (soft @ along)
    soft /= np.linalg.norm(soft)
    return line, soft, np.cross(along, soft)


def digits(net, title, start, side, r, kind, foot=False, which=range(5), down=True, sides=(-1, 1)):
    """One line along each side of each finger or toe, from an arch in the palm or the sole."""
    for n in which:
        line, soft, across = digit(side, n, foot)
        off = soft * (1 if down else -1)
        for s in sides:
            points = [line[2] * 0.4 + line[1] * 0.6 + off * 6 + across * s * 2] + [q + off * 3.2 + across * s * w for q, w in zip(line[2:], [5.5] * (len(line) - 3) + [2.5])]
            begin = nearest(start, point=points[0])
            net.run(title, np.array([begin, *points]), r, 0.55, kind, straight=True)


def complete_limbs(net, w, side):
    """Join branches after routing so extra vessels don't displace nerves or main trunks."""
    from place import tuck
    from ways import ease

    def vessel(kind, name):
        return net.true(net.made[kind, f'{w} {name}'][0][0])

    def branch(kind, name, stops, start, end):
        # Tucking adjacent curves independently can pull a junction apart.
        # Fade the correction out at both ends to preserve shared anchors.
        path = net.true(curve(stops))
        inner = tuck(path, 1.1 + start, 3.5 + start)
        t = np.linspace(0, 1, len(path))
        weight = np.minimum(1, np.minimum(t, 1 - t) * len(path) / 4)
        path = ease(path + weight[:, None] * (inner - path), 1.6)
        path[[0, -1]] = net.true([stops[0], stops[-1]])
        net.made.setdefault((kind, f'{w} {name}'), []).append((path, start, end))
        return net.true(path)

    palm = vessel(A, 'superficial palmar arch')
    deep = vessel(A, 'deep palmar arch')
    sole = vessel(A, 'plantar arch')
    branch(A, 'superficial palmar arch', [palm[-1], [250, -156, 819], deep[0]], .8, .95)
    branch(A, 'deep palmar arch', [deep[-1], vessel(A, 'ulnar artery')[-1]], .8, .95)
    branch(A, 'plantar arch', [sole[-1], vessel(A, 'dorsal artery of foot')[-1]], .9, 1)

    for foot, arch, part in [(False, palm, 'hand'), (True, sole, 'foot')]:
        name = f'digital arteries of {part}'
        dorsal = f'dorsal veins of {part}'
        back = vessel(V, dorsal)
        net.made[A, f'{w} {name}'].clear()
        del net.made[V, f'{w} {dorsal}'][1:]
        for n in range(5):
            line, soft, across = digit(side, n, foot)
            # A shared stem divides at the phalanx base. The sides meet in
            # a small pulp arcade, while venous return stays on the dorsum.
            width = (6 if n == 0 else 4.1 if n < 4 else 3.5) * (.86 if foot else 1)
            base = .65 * line[1] + .35 * line[2]
            split = base + soft * (width + 1)
            root = nearest(arch, point=split)
            stem = branch(A, name, [root, .55 * root + .45 * split + soft * 2, split], .85, .66)
            tip = line[-1] + soft * width
            for sign in (-1, 1):
                edge = line[2:] + soft * (width * .6) + sign * across * width
                edge[-1] += sign * across * (-.42 * width)
                branch(A, name, [stem[-1], *edge, tip], .56, .31)
            start = base - soft * (width + 1)
            ridge = net.true(tuck(net.true(line[2:] - soft * width), 1.7, 3.5))
            branch(V, dorsal, [nearest(back, point=start), start, *ridge], .78, .32)

    # Superior and inferior genicular branches wrap the condyles and
    # communicate along the medial and lateral margins of the patella.
    knee = center('SIDE patella', side)
    for kind, trunk, name, shift in [(A, 'popliteal artery', 'genicular arteries', 0),
                                     (V, 'popliteal vein', 'genicular veins', 3)]:
        pop = vessel(kind, trunk)
        for sign in (-1, 1):
            edges = []
            for height in (29, -30):
                z = knee[2] + height + shift
                rise = np.sign(height)
                bone_name = 'SIDE femur' if height > 0 else 'SIDE tibia'
                section = bone(bone_name, side)
                section = section[np.abs(section[:, 2] - z) < 4]
                x = (section[:, 0].max() if sign > 0 else section[:, 0].min()) + sign * 6
                line = branch(kind, name, [nearest(pop, z + 10 * rise + sign * 3), [x - sign * 9, -61, z + 6 * rise],
                              [x, -90, z - rise * 4], [x - sign * 6, -113, z - rise * 8],
                              [knee[0], knee[1] - 3, z + rise * 2]], 1.05, .55)
                edges.append(nearest(line, point=[knee[0] + sign * 22, -116, z]))
            branch(kind, name, [edges[0], knee + [sign * (25 + shift), 0, 5], knee + [sign * (22 + shift), 0, -9], edges[1]], .62, .58)


def posterior_veins(net):
    cava = solid_points('superior vena cava')
    net.run('Azygos vein', [[-6, front(z) - 4, z] for z in range(1040, 1262, 22)] + [[-14, front(1268) - 6, 1276], cava[np.abs(cava[:, 2] - 1282) < 4].mean(0) + [0, 4, 0]], 1.6, 2.4, V, straight=True)
    net.run('Hemiazygos vein', [[13, front(z) + 2, z] for z in range(1040, 1180, 22)] + [[6, front(1186) - 3, 1186], [-6, front(1190) - 4, 1190]], 1.3, 1.5, V, straight=True)


def collaterals(net, w, side):
    """Route communicating vessels between existing same-system centerlines."""
    from place import tuck
    from ways import ease

    # Existing endpoints can be buried in a rib or the proximal femur.
    # Correct the parent before using it to anchor a new branch.
    from ways import look
    away = ground()[2]

    def clear(points, gap, fixed=False):
        p = points.copy()
        # A signed local field also has a slope inside thick bone.
        lo = np.maximum(0, ((p.min(0) - LOW) / CELL).astype(int) - 14)
        hi = ((p.max(0) - LOW) / CELL).astype(int) + 15
        box = away[tuple(map(slice, lo, hi))]
        signed = box - CELL * ndi.distance_transform_edt(box == 0)

        def sample(q):
            return ndi.map_coordinates(signed, ((q - LOW) / CELL - lo - .5).T,
                                       order=1, mode='nearest')

        for _ in range(14):
            d = sample(p)
            grad = np.stack([sample(p + axis) - sample(p - axis)
                             for axis in np.eye(3) * 2], axis=1)
            grad /= np.maximum(.1, np.linalg.norm(grad, axis=1))[:, None]
            delta = grad * np.clip(gap - d, 0, 1.8)[:, None]
            if fixed:
                delta[[0, -1]] = 0
            p += ndi.gaussian_filter1d(delta, 1.2, axis=0, mode='nearest')
            if fixed:
                p[[0, -1]] = points[[0, -1]]
        return p

    for k, title in [(V, 'intercostal veins'), (A, 'lateral circumflex femoral artery'),
                     (V, 'ulnar vein')]:
        lines = net.made[k, f'{w} {title}']
        for i, (p, a, b) in enumerate(lines):
            if i and k == A:
                continue
            corrected = clear(p, 3.3)
            corrected[0] = p[0]
            lines[i] = corrected, a, b

    def path(kind, name, index=0):
        return net.true(net.made[kind, f'{w} {name}'][index][0])

    def link(kind, name, start, end, *via, radius=.85):
        # Preserve the exact junctions even where skin clearance is tight.
        stops = [start, *via, end]
        if np.linalg.norm(start - end) < 1.2:
            return
        p = net.way(stops, loose=5)
        p = ease(tuck(p, radius + 1.5, radius + 4), 2)
        p[[0, -1]] = net.true([start, end])
        p = clear(p, radius + 2.3, fixed=True)
        if name == 'carpal venous network':
            p[1:-1] = tuck(p[1:-1], 2.6, 4.2)
        net.made.setdefault((kind, f'{w} {name}'), []).append((p, radius, radius * .74))
        return net.true(p)

    for kind, suffix in [(A, 'artery'), (V, 'vein')]:
        def line(name):
            return path(kind, name + ' ' + suffix)

        # Recurrent vessels on either side of the distal humerus.
        arm, radial, ulnar = map(line, ('brachial', 'radial', 'ulnar'))
        outer = path(A, 'deep artery of arm')[-1] if kind == A else nearest(arm, 1125)
        link(kind, 'radial collateral and recurrent ' + suffix, outer, nearest(radial, 1010),
             [211, -54, 1090], [220, -65, 1055])
        link(kind, 'ulnar collateral and recurrent ' + suffix, nearest(arm, 1110),
             nearest(ulnar, 1015), [166, -70, 1075], [179, -57, 1045])
        link(kind, 'posterior interosseous ' + suffix, nearest(ulnar, 1025),
             nearest(radial, 879), [214, -60, 994], [238, -100, 912], radius=.7)

        # Continue both thoracic trunks down the abdominal wall. Join the
        # anterior ends of the intercostal branches at their own levels.
        chest = line('internal thoracic')
        lower = line('inferior epigastric')[-1] if kind == A else line('femoral')[0]
        via = [[29, -180, 1110], [31, -185, 1060]]
        if kind == V:
            via.extend([[31, -186, 990], [38, -182, 913]])
        belly = link(kind, 'superior epigastric artery' if kind == A else 'epigastric vein',
                     chest[-1], lower, *via, radius=1)
        ribs = 'intercostal arteries' if kind == A else 'intercostal veins'
        for j in range(9 if kind == A else 10):
            tip = path(kind, ribs, j)[-2]
            target = nearest(np.vstack([chest, belly]), tip[2])
            link(kind, 'anterior ' + ribs, tip, target, radius=.59)
        fib = line('fibular')
        ant = line('anterior tibial')
        post = line('posterior tibial')
        link(kind, 'lateral malleolar ' + suffix, fib[-1], ant[-1], [121, -78, 60])
        link(kind, 'medial malleolar ' + suffix, nearest(post, 82),
             nearest(ant, 79), [73, -92, 84], radius=.72)
        link(kind, 'communicating branch of fibular ' + suffix,
             nearest(fib, 144), nearest(post, 128), radius=.68)

    def fitted(kind, name, stops, a, b):
        # Fit a smooth centerline first, then correct local clearances without
        # letting independent shortest paths jump between muscle planes.
        p = net.true(curve(stops))
        p = ease(tuck(p, a + 2, a + 5), 6)
        p[[0, -1]] = net.true([stops[0], stops[-1]])
        p = clear(p, a + 2.2, fixed=True)
        net.made.setdefault((kind, f'{w} {name}'), []).append((p, a, b))
        return net.true(p)

    femur = bone('SIDE femur', side)

    def shaft(z, dx, dy):
        section = femur[np.abs(femur[:, 2] - z) < 5, :2]
        x, y = (section.min(0) + section.max(0)) / 2
        return [x + dx, y + dy, z]

    for kind, suffix in [(A, 'artery'), (V, 'vein')]:
        vein = kind == V
        fem = path(kind, 'femoral ' + suffix)
        deep = 'deep femoral ' + suffix
        net.made[kind, f'{w} {deep}'].clear()
        offset = -4 if vein else 0
        profunda = fitted(kind, deep, [nearest(fem, 813 if vein else 822),
                         [59 + offset, -142, 783], shaft(738, -34 + offset, 5),
                         shaft(665, -24 + offset, 18), shaft(595, -19 + offset, 21)], 2.2, .95)
        knee = path(kind, 'genicular veins' if vein else 'genicular arteries')
        fitted(kind, 'descending genicular ' + suffix, [nearest(fem, 616),
              [53 + offset, -109, 566], [48 + offset, -106, 513],
              nearest(knee, point=[49, -102, 470])], 1, .61)
        # A tapered posterior chain follows the shaft. Each perforator
        # leaves the profunda obliquely and joins the chain below its origin.
        distal = nearest(path(kind, 'popliteal ' + suffix), 538)
        chain = fitted(kind, 'perforating ' + suffix, [nearest(profunda, 767),
                      shaft(721, -9 + offset, 25), shaft(649, -5 + offset, 26),
                      shaft(591, -7 + offset, 24), distal], .96, .55)
        for z in (721, 660, 595):
            fitted(kind, 'perforating ' + suffix, [nearest(profunda, z),
                  nearest(chain, z - 36)], .7, .45)
        if vein:
            continue
        lateral = 'lateral circumflex femoral artery'
        medial = 'medial circumflex femoral artery'
        for name in (lateral, medial):
            net.made[A, f'{w} {name}'].clear()
        upper = fitted(A, lateral, [nearest(profunda, 797), [86, -151, 780],
                      [119, -137, 779], [139, -112, 789]], 1.4, .8)
        lower = fitted(A, lateral, [nearest(upper, point=[85, -151, 780]),
                      shaft(741, -9, -27), shaft(687, 3, -24),
                      shaft(610, 12, -21), shaft(555, 19, -15)], 1.25, .78)
        fitted(A, medial, [nearest(profunda, 802), [65, -115, 803],
              [79, -89, 811], [104, -76, 822]], 1.3, .7)
        fitted(A, 'trochanteric anastomosis', [upper[-1], [137, -89, 808],
              [121, -78, 820], path(A, medial)[-1]], .8, .62)
        lateral_knee = path(A, 'genicular arteries', 3)
        fitted(A, 'descending branch of lateral circumflex femoral artery',
              [lower[-1], [118, -117, 515], nearest(lateral_knee, point=[119, -101, 473])], .78, .55)

    # Posterior pelvis. The superior division follows the deep surface
    # of maximus toward medius. The inferior division descends into the
    # lower muscle belly. Coordinates are in the mirrored body frame.
    root = path(A, 'superior gluteal artery')[0]
    for title in ('superior gluteal artery', 'inferior gluteal artery', 'internal pudendal artery'):
        net.made[A, f'{w} {title}'].clear()
    iliac = bone('SIDE internal iliac vein', side)
    origin = iliac[iliac[:, 2] < iliac[:, 2].min() + 4].mean(0)
    for kind, suffix, start, shift in [(V, 'vein', origin, 4), (A, 'artery', root, 0)]:
        upper = 'superior gluteal ' + suffix
        lower = 'inferior gluteal ' + suffix
        superior = fitted(kind, upper, [start, [42, -54 - shift, 887],
                          [61, -46 - shift, 884 - shift], [84, -54 - shift, 893 - shift],
                          [101, -72 - shift, 900 - shift], [116, -91 - shift, 899 - shift]], 1.6, .36)
        fitted(kind, upper, [nearest(superior, point=[76, -53, 891]),
               [95, -55 - shift, 882 - shift], [113, -60 - shift, 865 - shift],
               [126 - shift, -78 - shift, 847 - shift]], .91, .3)
        inferior = fitted(kind, lower, [nearest(superior, point=[39, -55, 890]),
                          [48 - shift, -50, 866], [56 - shift, -46, 842],
                          [68 - shift, -45, 816], [87 - shift, -50, 785],
                          [106 - shift, -63, 757]], 1.4, .34)
        fitted(kind, lower, [nearest(inferior, 854), [67, -39 - shift, 843 - shift],
               [93, -41 - shift, 835 - shift], [116, -53 - shift, 815 - shift]], .87, .29)
        fitted(kind, lower, [nearest(inferior, 832), [54 - shift, -38, 812],
               [54 - shift, -34, 798], [65 - shift, -42, 783]], .72, .27)
    inferior = path(A, 'inferior gluteal artery')
    fitted(A, 'cruciate anastomosis', [nearest(inferior, 816), [82, -53, 807],
           [95, -64, 811], path(A, 'medial circumflex femoral artery')[-1]], .79, .58)

    # Lateral wall landmarks measured on the fitted meshes, in mm.
    artery_tip, vein_tip, rectal_tip = {
        1: ([20, -138, 878.7], [22.7, -142, 882.6], [10.5, -80.3, 809.6]),
        -1: ([24, -138, 879.3], [25.6, -141, 882.6], [10.4, -85.4, 808]),
    }[side]
    for kind, title, start, end, off in [
            (V, 'uterine vein', origin, vein_tip, 3),
            (A, 'uterine artery', path(A, 'uterine artery')[0], artery_tip, 0)]:
        net.made[kind, f'{w} {title}'].clear()
        fitted(kind, title, [start, [31 + off, -88, 879], [21 + off, -108, 858],
               [24 + off, -125, 869], end], 1.2, .5)

    # Continue the pudendal supply along the lateral pelvic floor to the
    # vaginal branch of the uterine artery, with a fine rectal tributary.
    pudendal = fitted(A, 'internal pudendal artery',
                      [nearest(inferior, 869), [49, -66, 837],
                       [38, -89, 811], [23, -105, 802]], 1.15, .62)
    fitted(A, 'vaginal artery', [pudendal[-1], [17, -112, 810],
           [20, -111, 837], nearest(path(A, 'uterine artery'), 862)], .63, .52)
    fitted(A, 'inferior rectal artery', [nearest(pudendal, 820),
           [30, -80, 812], rectal_tip], .65, .24)
    link(A, 'obturator anastomosis', path(A, 'obturator artery')[-1],
         nearest(path(A, 'medial circumflex femoral artery'), point=[62, -112, 799]), radius=.65)

    # Paired circumflex paths meet outside the surgical neck. The scapular
    # vessels turn around the lateral border below the glenoid.
    scapula = bone('SIDE scapula', side)
    humerus = bone('SIDE humerus', side)
    net.made[A, f'{w} posterior circumflex humeral artery'].clear()
    net.made[A, f'{w} subscapular artery'].clear()
    for kind, suffix, dz in [(A, 'artery', 0), (V, 'vein', -4)]:
        axillary = path(kind, 'axillary ' + suffix)
        z = 1267 + dz
        section = humerus[np.abs(humerus[:, 2] - z) < 4, :2]
        x, y = (section.min(0) + section.max(0)) / 2
        outer = section[:, 0].max() + 5
        rear = section[:, 1].max() + 6
        front_y = section[:, 1].min() - 6
        joint = [outer, y, z + 3]
        posterior = fitted(kind, 'posterior circumflex humeral ' + suffix,
                           [nearest(axillary, z + 4), [134, rear - 2, z - 1],
                            [x, rear, z], [outer - 4, rear - 4, z + 2], joint], 1.1, .68)
        fitted(kind, 'anterior circumflex humeral ' + suffix,
               [nearest(axillary, z - 4), [x - 6, front_y, z - 2],
                [x + 8, front_y, z + 2], joint], .82, .68)

        def edge(level):
            band = scapula[np.abs(scapula[:, 2] - level) < 4]
            tip = band[band[:, 0].argmax()]
            return [tip[0] + 7 - dz, tip[1] - 1, level]

        trunk = fitted(kind, 'subscapular ' + suffix,
                       [nearest(axillary, 1281 + dz), [124 - dz, -61, 1256],
                        edge(1234), edge(1210), [91 - dz, -32, 1193]], 1.32, .72)
        fitted(kind, 'circumflex scapular ' + suffix,
               [nearest(trunk, 1241), [111 - dz, -35, 1255 + dz],
                [124, -42, 1264 + dz], nearest(posterior, point=[137, rear, z])], .88, .62)
        ribs = 'intercostal arteries' if kind == A else 'intercostal veins'
        rib_line = path(kind, ribs, 5 if kind == A else 6)
        fitted(kind, 'thoracodorsal ' + suffix,
               [trunk[-1], [91 - dz, -39, 1179],
                nearest(rib_line, point=[88, -51, 1164])], .72, .54)

    for name, index in [('thoracoacromial artery', 0), ('lateral thoracic artery', 2)]:
        tip = path(A, name)[-1]
        link(A, 'thoracic anastomoses', tip,
             nearest(path(A, 'intercostal arteries', index), point=tip), radius=.65)
    link(A, 'palmar carpal artery', path(A, 'common interosseous artery')[-1],
         nearest(path(A, 'deep palmar arch'), point=[260, -122, 820]))
    for name in ('median vein of forearm', 'radial vein', 'ulnar vein'):
        tip = path(V, name)[-1]
        back = path(V, 'dorsal veins of hand')
        target = nearest(back[look(away, net.true(back)) > 3], point=tip)
        if name == 'ulnar vein':
            target = nearest(path(V, 'basilic vein'), 855)
            link(V, 'carpal venous network', tip, target, [251, -93, 838], radius=.7)
        else:
            link(V, 'carpal venous network', tip, target, [265, -153, 846])
    for name in ('anterior tibial vein', 'posterior tibial vein'):
        tip = path(V, name)[-1]
        link(V, 'tarsal venous network', tip, nearest(path(V, 'dorsal veins of foot'), point=tip))

    # Use the same posterior trunks as middle(), including the crossover.
    central = Net(1)
    posterior_veins(central)
    trunk = net.true(central.made[V, 'Hemiazygos vein' if side == 1 else 'Azygos vein'][0][0])
    if side == 1:
        trunk = link(V, 'accessory hemiazygos vein', nearest(trunk, 1170),
                     path(V, 'intercostal veins')[0], [10, front(1210) - 4, 1210],
                     [10, front(1240) - 4, 1240], radius=1.25)
        trunk = np.vstack([trunk, central.made[V, 'Hemiazygos vein'][0][0]])
    for i in range(10):
        root = path(V, 'intercostal veins', i)[0]
        link(V, 'posterior intercostal tributaries', root, nearest(trunk, point=root), radius=.91)
    for i in range(4):
        # Pass behind the renal capsule before turning around the flank.
        lumbar = net.made[A, f'{w} lumbar arteries'][i][0]
        if i == 1:
            # Drop below the twelfth rib before the lateral turn.
            lumbar[:, 2] -= 9 * np.linspace(0, 1, len(lumbar)) ** 2
        lumbar[:] = clear(lumbar, 3.4, fixed=True)
        tip = path(A, 'lumbar arteries', i)[-1]
        # Keep both halves together through the renal clearance transform.
        link(A, 'lumbar arteries', tip, nearest(path(A, 'inferior epigastric artery'), tip[2]),
             [91, -135, tip[2] - 6], [78, -163, tip[2] - 11], radius=.55)


def limb(side):
    """All vessels and nerves of one side."""
    net, w = Net(side), WORD[side]
    arteries(net, w, side)
    veins(net, w, side)
    nerves(net, w, side)
    complete_limbs(net, w, side)
    collaterals(net, w, side)
    out = []
    for (kind, title), lines in net.made.items():
        out.append((kind, title, np.concatenate([sweep(p, np.linspace(a, b, 12)) for p, a, b in lines])))
    return out


def end_of(name, side, z):
    """Where a vessel of the source ends, so that ours goes on from there."""
    p = bone(name, side)
    return p[np.abs(p[:, 2] - z) <= 3].mean(0)


def arteries(net, w, side):
    # Neck and head.
    carotid = end_of('SIDE common carotid artery', side, 1350)
    c = net.run(f'{w} common carotid artery (upper part)', [carotid, [19, -96, 1372], [22, -101, 1394]], 2.9, 2.9, A)
    fork = c[-1]
    i = net.run(f'{w} internal carotid artery', [fork, [24, -99, 1412], [25, -102, 1440], [22, -106, 1458], [15, -116, 1478], [11, -127, 1489], [10, -124, 1499]], 2.5, 1.9, A, straight=True)
    e = net.run(f'{w} external carotid artery', [fork, [27, -106, 1412], [37, -106, 1436], [43, -104, 1462]], 2.2, 1.7, A)
    net.run(f'{w} superior thyroid artery', [nearest(e, 1400), [18, -107, 1392], [15, -106, 1380]], 1.0, 0.7, A)
    net.run(f'{w} lingual artery', [nearest(e, 1406), [22, -118, 1409], [11, -130, 1412], [6, -150, 1417]], 1.1, 0.6, A)
    f = net.run(f'{w} facial artery', [nearest(e, 1410), [30, -120, 1414], [39, -137, 1414], [36, -148, 1430], [25, -162, 1444], [18, -166, 1466], [16, -163, 1484]], 1.2, 0.6, A, skin=True)
    net.run(f'{w} superior labial artery', [nearest(f, 1444), [14, -174, 1446], [2, -180, 1447]], 0.7, 0.5, A, skin=True)
    net.run(f'{w} maxillary artery', [e[-1], [36, -116, 1462], [28, -132, 1464], [20, -136, 1466]], 1.2, 0.7, A)
    t = net.run(f'{w} superficial temporal artery', [e[-1], [54, -106, 1484], [57, -112, 1506]], 1.2, 0.9, A, skin=True)
    net.run(f'{w} superficial temporal artery', [t[-1], [54, -134, 1524], [40, -156, 1544]], 0.8, 0.5, A, skin=True)
    net.run(f'{w} superficial temporal artery', [t[-1], [57, -100, 1530], [46, -84, 1556]], 0.8, 0.5, A, skin=True)
    net.run(f'{w} occipital artery', [nearest(e, 1420), [36, -92, 1444], [44, -72, 1460], [34, -48, 1484], [24, -38, 1520]], 1.1, 0.5, A, skin=True)
    sub = bone('SIDE subclavian artery', side)
    near = lambda x: sub[np.abs(sub[:, 0] - x) < 3].mean(0)
    climb = [holes()[n, side] for n in SPINE[5::-1] if (n, side) in holes()]
    net.run(f'{w} vertebral artery', [near(25), [24, -88, 1346], *climb, [21, -80, 1455], [8, -92, 1462], [3, -112, 1470]], 1.6, 1.4, A, straight=True)
    net.run(f'{w} thyrocervical trunk', [near(30), [30, -92, 1344], [20, -92, 1356]], 1.3, 0.8, A)
    # Around the base of the brain.
    top = i[-1]
    net.run(f'{w} middle cerebral artery', [top, [22, -128, 1504], [36, -126, 1510], [46, -112, 1524], [50, -92, 1536]], 1.3, 0.6, A, straight=True)
    net.run(f'{w} anterior cerebral artery', [top, [3, -138, 1506], [2, -154, 1520], [2, -152, 1540], [2, -122, 1552], [2, -92, 1550]], 1.1, 0.6, A, straight=True)
    net.run(f'{w} posterior cerebral artery', [[0, -124, 1498], [12, -116, 1500], [22, -98, 1503], [18, -70, 1510], [8, -48, 1516]], 1.1, 0.6, A, straight=True)
    net.run(f'{w} posterior communicating artery', [top, [10, -119, 1500]], 0.7, 0.7, A, straight=True)
    # Shoulder, arm and hand.
    axil = net.run(f'{w} axillary artery', [near(sub[:, 0].max() - 3), [96, -88, 1302], [120, -82, 1282], [138, -80, 1252]], 2.7, 2.4, A)
    net.run(f'{w} thoracoacromial artery', [nearest(axil, point=[92, -90, 1306]), [92, -112, 1300], [84, -128, 1284]], 1.1, 0.6, A)
    net.run(f'{w} lateral thoracic artery', [nearest(axil, point=[102, -88, 1298]), [104, -110, 1270], [106, -112, 1210]], 1.1, 0.6, A)
    net.run(f'{w} subscapular artery', [nearest(axil, point=[122, -82, 1280]), [122, -62, 1258], [110, -44, 1226], [104, -42, 1200]], 1.4, 0.7, A)
    net.run(f'{w} posterior circumflex humeral artery', [nearest(axil, point=[130, -80, 1270]), [136, -52, 1268], [158, -54, 1276], [165, -74, 1278]], 1.1, 0.6, A)
    brach = net.run(f'{w} brachial artery', [axil[-1], [158, -76, 1200], [167, -74, 1150], [178, -80, 1100], [190, -84, 1062], [198, -88, 1042]], 2.3, 1.9, A)
    net.run(f'{w} deep artery of arm', [nearest(brach, 1228), [160, -52, 1204], [182, -50, 1160], [204, -58, 1110]], 1.2, 0.7, A)
    rad = net.run(f'{w} radial artery', [brach[-1], [214, -104, 1000], [230, -122, 940], [246, -138, 880], [249, -143, 856]], 1.5, 1.3, A)
    uln = net.run(f'{w} ulnar artery', [brach[-1], [207, -84, 1016], [220, -90, 960], [240, -104, 895], [249, -112, 856], [248, -113, 836]], 1.6, 1.3, A)
    net.run(f'{w} common interosseous artery', [nearest(uln, 1018), [216, -88, 1004], [230, -96, 950], [246, -112, 890]], 1.0, 0.7, A)
    palm = net.run(f'{w} superficial palmar arch', [uln[-1], [249, -118, 806], [254, -136, 800], [252, -148, 808]], 1.2, 0.8, A, straight=True)
    net.run(f'{w} deep palmar arch', [rad[-1], [264, -152, 836], [260, -144, 822], [260, -124, 820], [uln[-1][0] + 4, -114, 826]], 1.0, 0.8, A, straight=True)
    digits(net, f'{w} digital arteries of hand', palm, side, 0.75, A)
    # Chest wall.
    inner = [near(28)] + [chest_edge(z) for z in (1296, 1270, 1240, 1210, 1180, 1155)]
    net.run(f'{w} internal thoracic artery', inner, 1.3, 0.8, A)
    aorta = bone('descending aorta')* [side, 1, 1]
    for n in range(2, 11):
        line = rib(n, side) - [0, 0, 2.6]
        z = line[0][2]
        start = aorta[np.abs(aorta[:, 2] - np.clip(z - 6, 990, 1270)) < 4].mean(0)
        net.run(f'{w} intercostal arteries', [start, [21, front(z) + 12, z + 1], line[0], *line[2::3], line[-1]], 0.85, 0.5, A, straight=True)
    # Hip, leg and foot.
    ext = end_of('SIDE external iliac artery', side, 850)
    fem = net.run(f'{w} femoral artery', [ext, [42, -166, 826], [48, -156, 790], [54, -140, 710], [56, -120, 630], [64, -96, 566], [74, -74, 516], [82, -60, 462], [90, -60, 420], [95, -64, 392]], 3.3, 2.3, A, keep=False)
    cut = np.abs(fem[:, 2] - 560).argmin()
    net.lay(f'{w} femoral artery', fem[:cut + 1] * [side, 1, 1], 3.3, 2.7, A)
    pop = net.lay(f'{w} popliteal artery', fem[cut:] * [side, 1, 1], 2.7, 2.3, A)
    deep = net.run(f'{w} deep femoral artery', [nearest(fem, 812), [60, -140, 780], [70, -122, 700], [74, -100, 610]], 2.2, 1.0, A)
    net.run(f'{w} lateral circumflex femoral artery', [nearest(deep, 796), [92, -136, 786], [122, -112, 782]], 1.4, 0.7, A)
    net.run(f'{w} lateral circumflex femoral artery', [nearest(deep, 790), [96, -140, 760], [104, -136, 680], [108, -128, 560]], 1.2, 0.6, A)
    net.run(f'{w} medial circumflex femoral artery', [nearest(deep, 798), [62, -116, 806], [82, -80, 812], [104, -76, 822]], 1.3, 0.7, A)
    ant = net.run(f'{w} anterior tibial artery', [pop[-1], [104, -78, 380], [104, -90, 360], [106, -88, 250], [100, -94, 130], [94, -102, 66]], 1.7, 1.4, A)
    dor = net.run(f'{w} dorsal artery of foot', [ant[-1], [100, -118, 58], [107, -140, 44], [112, -156, 30]], 1.4, 1.0, A)
    trunk = net.run(f'{w} tibiofibular trunk', [pop[-1], [96, -64, 362]], 2.0, 1.9, A)
    post = net.run(f'{w} posterior tibial artery', [trunk[-1], [90, -62, 300], [84, -58, 200], [76, -50, 110], [73, -50, 66], [80, -58, 36]], 1.8, 1.4, A)
    net.run(f'{w} fibular artery', [trunk[-1], [104, -60, 310], [106, -56, 200], [106, -46, 100], [111, -40, 52]], 1.5, 0.8, A)
    sole = net.run(f'{w} plantar arch', [post[-1], [96, -84, 17], [118, -108, 13], [131, -134, 15], [120, -146, 19], [110, -146, 22]], 1.2, 0.9, A, straight=True)
    net.run(f'{w} medial plantar artery', [post[-1], [88, -90, 20], [95, -130, 14], [100, -160, 9]], 1.0, 0.6, A, straight=True)
    digits(net, f'{w} digital arteries of foot', sole, side, 0.7, A, foot=True)
    # Pelvis and buttock.
    inn = bone('SIDE internal iliac artery', side)
    low = lambda z: inn[np.abs(inn[:, 2] - max(z, inn[:, 2].min() + 2)) < 4].mean(0)
    net.run(f'{w} superior gluteal artery', [low(905), [46, -52, 884], [72, -42, 890], [92, -48, 906]], 1.7, 0.8, A)
    net.run(f'{w} inferior gluteal artery', [low(892), [48, -56, 858], [66, -44, 836], [72, -46, 800]], 1.5, 0.7, A)
    net.run(f'{w} obturator artery', [low(910), [40, -96, 872], [42, -128, 846], [46, -134, 826], [50, -128, 800]], 1.1, 0.7, A)
    womb = solid_points('cervix').mean(0)
    net.run(f'{w} uterine artery', [low(905), [30, -84, 876], [16, womb[1], womb[2] + 6], [18, womb[1] - 6, womb[2] + 34]], 1.2, 0.7, A)
    ovary = bone('SIDE ovary', side).mean(0)
    net.run(f'{w} internal pudendal artery', [low(892), [48, -58, 856], [50, -72, 830], [38, -92, 808], [18, -118, 800]], 1.2, 0.6, A)
    # Up behind the straight muscle of the belly.
    net.run(f'{w} inferior epigastric artery', [ext + [-1, 0, 4], [48, -172, 872], [40, -186, 920], [34, -190, 980], [34, -190, 1040]], 1.1, 0.6, A)
    for n, name in enumerate(SPINE[-6:-2]):
        z = bone(name)[np.abs(bone(name)[:, 0]) < 12][:, 2].mean()
        start = aorta[np.abs(aorta[:, 2] - max(z, aorta[:, 2].min() + 2)) < 4].mean(0)
        net.run(f'{w} lumbar arteries', [start, [26, front(z) + 10, z], [34, front(z) + 30, z], [58, front(z) + 34, z - 2]], 0.9, 0.5, A, straight=True)
    net.run(f'{w} ovarian artery', [aorta[np.abs(aorta[:, 2] - 1038) < 4].mean(0), [30, -138, 1000], [42, -140, 940], ovary], 0.9, 0.6, A)


@lru_cache(None)
def chest_edge(z):
    """Just behind the front ends of the ribs, beside the breastbone."""
    p = np.concatenate([bone(p[1]) for p in solids() if p[2] == 'cartilage' or 'sternum' in p[1] or 'manubrium' in p[1]])
    for wide in (4, 7, 12):
        q = p[(np.abs(np.abs(p[:, 0]) - 20) < wide) & (np.abs(p[:, 2] - z) < wide + 3)]
        if len(q):
            return np.array([20.0, q[:, 1].max() + 3.5, z])
    raise ValueError(f'no rib end near {z}')


def veins(net, w, side):
    made = {title: lines[0][0] * [side, 1, 1] for (_, title), lines in net.made.items()}
    beside = lambda title, off: [p + off for p in resample(made[f'{w} {title}'], 45)]
    jug = end_of('SIDE internal jugular vein', side, 1356)
    j = net.run(f'{w} internal jugular vein (upper part)', [jug, [28, -96, 1386], [31, -98, 1410], [31, -96, 1438], [27, -96, 1455]], 3.4, 2.8, V)
    net.run(f'{w} facial vein', [nearest(j, 1404), [36, -124, 1410], [42, -140, 1420], [32, -154, 1440], [22, -160, 1466], [18, -160, 1484]], 1.3, 0.7, V, skin=True)
    sub = bone('SIDE subclavian vein', side)
    near = lambda x: sub[np.abs(sub[:, 0] - x) < 3].mean(0)
    net.run(f'{w} external jugular vein', [near(44), [44, -88, 1352], [42, -92, 1390], [45, -98, 1424], [50, -102, 1456], [56, -104, 1500]], 1.7, 0.9, V, skin=True)
    net.run(f'{w} vertebral vein', [near(24) + [0, 0, 2], *[holes()[n, side] + [2.2, 1.0, 0] for n in SPINE[5::-1] if (n, side) in holes()]], 1.0, 0.8, V, straight=True)
    # Sinuses inside the skull.
    net.run(f'{w} transverse and sigmoid sinus', [j[-1], [32, -82, 1462], [40, -76, 1474], [40, -62, 1484], [24, -51, 1490], [1, -47, 1492]], 2.6, 2.4, V, straight=True)
    # Arm and hand.
    axil = net.run(f'{w} axillary vein', [near(sub[:, 0].max() - 3), [96, -96, 1296], [118, -90, 1274], [134, -84, 1248]], 3.2, 2.7, V)
    brach = net.run(f'{w} brachial vein', [axil[-1], *beside('brachial artery', [-3, 2, 0])[1:]], 1.6, 1.3, V)
    net.run(f'{w} radial vein', [brach[-1], *beside('radial artery', [2, 2, 0])[1:]], 1.0, 0.8, V)
    net.run(f'{w} ulnar vein', [brach[-1], *beside('ulnar artery', [1, 3, 0])[1:]], 1.0, 0.8, V)
    ceph = net.run(f'{w} cephalic vein', [nearest(axil, point=[92, -98, 1300]), [106, -118, 1300], [134, -98, 1282], [152, -98, 1252], [178, -98, 1190], [200, -92, 1110], [212, -92, 1062], [236, -118, 980], [262, -140, 900], [268, -150, 858], [272, -152, 838]], 1.7, 1.2, V, skin=True)
    basil = net.run(f'{w} basilic vein', [axil[-1], [158, -72, 1180], [165, -76, 1120], [170, -80, 1076], [196, -64, 1010], [226, -70, 950], [254, -90, 890], [272, -104, 850], [276, -108, 830]], 1.6, 1.2, V, skin=True)
    net.run(f'{w} median cubital vein', [nearest(ceph, 1052), [196, -98, 1064], nearest(basil, 1086)], 1.4, 1.4, V, skin=True)
    net.run(f'{w} median vein of forearm', [nearest(ceph, 1044), [212, -112, 1000], [228, -124, 930], [244, -128, 866]], 1.0, 0.7, V, skin=True)
    back = net.run(f'{w} dorsal veins of hand', [ceph[-1], [279, -150, 806], [285, -132, 798], [282, -112, 806], basil[-1]], 1.1, 1.1, V, skin=True)
    digits(net, f'{w} dorsal veins of hand', back, side, 0.9, V, down=False, sides=(0,))
    # Chest wall.
    for n in range(1, 11):
        line = rib(n, side) - [0, 0, 0.4]
        z = line[0][2]
        azygos = [np.interp(z, [1000, 1260], [6, 6]), front(z) - 4, min(z, 1262)]
        net.run(f'{w} intercostal veins', [azygos, [21, front(z) + 12, z + 3], line[0], *line[2::3], line[-1]], 0.95, 0.6, V, straight=True)
    net.run(f'{w} internal thoracic vein', [near(22)] + [chest_edge(z) + [-3, 0, 0] for z in (1296, 1270, 1240, 1210, 1180, 1155)], 1.3, 0.8, V)
    # Leg and foot.
    ext = end_of('SIDE external iliac vein', side, 850)
    fem = net.run(f'{w} femoral vein', [ext, *beside('femoral artery', [-5, 3, 0])[1:-1], *beside('popliteal artery', [0, 6, 0])[1:]], 3.7, 2.5, V, keep=False)
    cut = np.abs(fem[:, 2] - 560).argmin()
    pop = net.lay(f'{w} popliteal vein', fem[cut:] * [side, 1, 1], 3.0, 2.5, V)
    fem = net.lay(f'{w} femoral vein', fem[:cut + 1] * [side, 1, 1], 3.7, 3.0, V)
    net.run(f'{w} deep femoral vein', [nearest(fem, 806), *beside('deep femoral artery', [-3, 2, 0])[1:]], 2.3, 1.1, V)
    net.run(f'{w} posterior tibial vein', [pop[-1], *beside('posterior tibial artery', [3, 2, 0])], 1.7, 1.2, V)
    net.run(f'{w} anterior tibial vein', [pop[-1], *beside('anterior tibial artery', [3, 0, 0])[1:]], 1.4, 1.0, V)
    net.run(f'{w} fibular vein', [pop[-1], *beside('fibular artery', [-3, 1, 0])], 1.3, 0.8, V)
    great = net.run(f'{w} great saphenous vein', [nearest(fem, 822), [40, -172, 806], [28, -150, 720], [30, -118, 600], [38, -84, 480], [50, -72, 400], [70, -92, 300], [78, -88, 200], [73, -84, 100], [72, -90, 66], [92, -140, 40], [102, -168, 26]], 2.0, 1.3, V, skin=True)
    small = net.run(f'{w} small saphenous vein', [nearest(pop, 446), [88, -36, 420], [94, -28, 330], [100, -30, 200], [108, -34, 90], [118, -48, 42], [136, -98, 30], [142, -130, 24]], 1.6, 1.1, V, skin=True)
    arch = net.run(f'{w} dorsal veins of foot', [great[-1], [116, -170, 28], [130, -160, 26], small[-1]], 1.2, 1.1, V, skin=True)
    digits(net, f'{w} dorsal veins of foot', arch, side, 0.8, V, foot=True, down=False, sides=(0,))
    net.run(f'{w} uterine vein', beside('uterine artery', [2, 3, 1]), 1.4, 0.9, V)
    net.run(f'{w} ovarian vein', beside('ovarian artery', [3, 2, 0]), 1.0, 0.8, V)


@lru_cache(None)
def front(z):
    """How far forward the bodies of the spine reach at a height."""
    out = []
    for name in SPINE:
        p = bone(name)
        q = p[(np.abs(p[:, 0]) < 7) & (np.abs(p[:, 2] - z) < 9)]
        if len(q):
            out.append(q[:, 1].min())
    return min(out)


def nerves(net, w, side):
    made = {title: lines[0][0] * [side, 1, 1] for (_, title), lines in net.made.items()}
    beside = lambda title, off, a=0, b=None: [p + off for p in resample(made[f'{w} {title}'], 45)][a:b]
    out = {}
    levels = [f'C{i}' for i in range(1, 9)] + [f'T{i}' for i in range(1, 13)] + [f'L{i}' for i in range(1, 6)]
    names = {'C': 'cervical', 'T': 'thoracic', 'L': 'lumbar', 'S': 'sacral'}

    def exit_at(level, stops, r=1.1, end=None):
        """A nerve from the cord, down its canal and out between two bones. Below the end of the cord they hang down side by side."""
        z = gaps()[root(level)]
        turn = 0.6 * int(level[1:])
        path = [in_canal(z + 5, 5.5)] if z > CORD_END - 6 else [in_canal(CORD_END + 5, 2 + np.cos(turn)), *[in_canal(h, 3.5 + 1.5 * np.sin(turn)) for h in np.arange(CORD_END - 22, z + 14, -30)], in_canal(z + 6, 6.0)]
        door = in_canal(z, 0) + [19 if level[0] == 'C' else 17 if level[0] == 'T' else 22, -4 if level[0] != 'C' else -6, -3]
        name = f'{w} {NTH[int(level[1:]) - 1]} {names[level[0]]} nerve'
        out[level] = net.run(name, [*path, door, *stops], r, end or r, N, straight=level[0] != 'L')
        return out[level]

    # Neck and arm.
    exit_at('C1', [], 0.8), exit_at('C2', [], 0.9), exit_at('C3', [], 0.9)
    for level, stops in (('C4', [[36, -88, 1378]]), ('C5', [[31, -86, 1366], [46, -84, 1346]]), ('C6', [[31, -82, 1357], [46, -84, 1344]]), ('C7', [[33, -76, 1348], [50, -81, 1335]]),
                         ('C8', [[31, -68, 1344], [48, -78, 1331]]), ('T1', [[28, -62, 1337], [46, -77, 1329]])):
        exit_at(level, stops, 1.3)
    upper, middle, lower = out['C6'][-1], out['C7'][-1], out['C8'][-1]
    hub = nearest(made[f'{w} axillary artery'], point=[104, -86, 1296])
    side_, back, inner = hub + [4, -5, 4], hub + [3, 6, 2], hub + [-5, 2, -4]
    plexus = f'{w} brachial plexus'
    net.run(plexus, [out['C5'][-1], upper], 1.4, 1.4, N, straight=True)
    net.run(plexus, [out['T1'][-1], lower], 1.4, 1.4, N, straight=True)
    a = net.run(plexus, [upper, [74, -84, 1326], side_], 1.8, 1.6, N, loose=4)
    b = net.run(plexus, [middle, [74, -78, 1322], back], 1.8, 1.7, N, loose=4)
    c = net.run(plexus, [lower, [72, -78, 1316], inner], 1.8, 1.6, N, loose=4)
    net.run(plexus, [nearest(b, point=[66, -80, 1326]), nearest(a, point=[92, -88, 1310])], 1.1, 1.1, N, straight=True)
    net.run(plexus, [nearest(a, point=[62, -84, 1332]), nearest(b, point=[92, -80, 1310])], 1.1, 1.1, N, straight=True)
    net.run(plexus, [nearest(c, point=[62, -78, 1322]), nearest(b, point=[90, -80, 1310])], 1.1, 1.1, N, straight=True)
    side_, back, inner = a[-1], b[-1], c[-1]
    net.run(f'{w} musculocutaneous nerve', [side_, [138, -88, 1262], [164, -84, 1200], [188, -82, 1110], [206, -92, 1062], [226, -118, 990], [250, -140, 890]], 1.2, 0.7, N)
    net.run(f'{w} axillary nerve', [back, [122, -72, 1276], [138, -50, 1270], [160, -52, 1274], [167, -80, 1276]], 1.3, 0.7, N)
    radial = net.run(f'{w} radial nerve', [back, [130, -70, 1262], [152, -54, 1222], [174, -50, 1184], [194, -54, 1140], [206, -70, 1096], [212, -78, 1066]], 1.7, 1.4, N)
    r = net.run(f'{w} superficial branch of radial nerve', [radial[-1], [224, -98, 1006], [244, -122, 930], [262, -144, 872], [270, -152, 840]], 1.0, 0.8, N)
    digits(net, f'{w} superficial branch of radial nerve', r, side, 0.6, N, down=False, sides=(1,), which=range(3))
    net.run(f'{w} posterior interosseous nerve', [radial[-1], [224, -72, 1030], [240, -82, 980], [254, -100, 920], [270, -118, 860]], 1.0, 0.6, N)
    med = net.run(f'{w} median nerve', [side_, *beside('brachial artery', [-1, -4, 0], 0, -1), [196, -86, 1050], [212, -92, 1000], [226, -106, 940], [242, -120, 885], [249, -125, 850], [250, -127, 830], [251, -130, 814]], 1.7, 1.4, N)
    net.run(f'{w} median nerve', [inner, nearest(med, 1254)], 1.3, 1.4, N, straight=True)
    digits(net, f'{w} median nerve', med[-3:], side, 0.7, N, which=range(3))
    digits(net, f'{w} median nerve', med[-3:], side, 0.7, N, which=(3,), sides=(-1,))
    ul = net.run(f'{w} ulnar nerve', [inner, [146, -74, 1240], [160, -66, 1170], [167, -56, 1110], [169, -52, 1076], [180, -58, 1040], [212, -82, 970], [238, -98, 900], [249, -107, 852], [248, -110, 832], [252, -112, 812]], 1.5, 1.2, N)
    digits(net, f'{w} ulnar nerve', ul[-3:], side, 0.7, N, which=(4,))
    digits(net, f'{w} ulnar nerve', ul[-3:], side, 0.7, N, which=(3,), sides=(1,))
    # Down through the chest.
    net.run(f'{w} phrenic nerve', [out['C4'][-1], [32, -96, 1350], [27, -98, 1318], [26, -112, 1290], [42, -112, 1244], [62, -112, 1204], [58, -116, 1186]], 0.9, 0.7, N)
    net.run(f'{w} vagus nerve', [[17, -96, 1460], [24, -95, 1430], [24, -94, 1390], [21, -93, 1350], [16, -90, 1314], [14, -80, 1280], [12, -82, 1240], [9, -98, 1190], [6, -126, 1150], [10, -146, 1120]], 1.2, 0.8, N)
    net.run(f'{w} sympathetic trunk', [[22, -94, 1430], [24, front(1390) + 5, 1390], *[[17 if z > 1100 else 21, front(z) + (13 if z > 1100 else 8), z] for z in range(1340, 960, -28)], [22, -92, 930]], 0.9, 0.7, N)
    for n in range(12):
        if n:
            exit_at(f'T{n + 1}', [], 1.0)
        line = rib(n, side) - [0, 0, 4.6 if n else 3]
        net.run(f'{w} intercostal nerves', [out[f'T{n + 1}'][-1], line[0], *line[2::3], line[-1]], 0.8, 0.5, N, straight=True)
    # Lower back, hip and leg.
    exit_at('L1', [[52, -84, 1046], [92, -100, 1006], [112, -130, 968], [96, -166, 938]], 1.1, 0.7)
    for level, stop in (('L2', [36, -104, 1016]), ('L3', [44, -110, 986]), ('L4', [50, -112, 960]), ('L5', [34, -78, 938])):
        exit_at(level, [stop], 1.5)
    fem = net.run(f'{w} femoral nerve', [out['L4'][-1], [62, -128, 920], [60, -152, 880], [60, -160, 846], [62, -156, 814]], 2.2, 1.9, N)
    net.run(f'{w} femoral nerve', [out['L2'][-1], out['L3'][-1], out['L4'][-1]], 1.6, 1.9, N)
    net.run(f'{w} lateral cutaneous nerve of thigh', [out['L2'][-1], [72, -96, 980], [100, -130, 930], [106, -152, 902]], 0.9, 0.9, N)
    net.run(f'{w} lateral cutaneous nerve of thigh', [[106, -152, 902], [120, -146, 830], [130, -130, 720], [128, -122, 580]], 0.9, 0.5, N, skin=True)
    net.run(f'{w} genitofemoral nerve', [out['L2'][-1], [40, -134, 970], [46, -148, 910], [48, -166, 850], [50, -172, 800]], 0.8, 0.5, N)
    net.run(f'{w} femoral nerve', [fem[-1], [84, -146, 760], [94, -140, 690], [100, -130, 600]], 1.2, 0.7, N)
    saph = net.run(f'{w} saphenous nerve', [fem[-1], *beside('femoral artery', [4, -4, 0], 2, -1), [48, -92, 520], [44, -80, 470]], 1.0, 0.9, N)
    net.run(f'{w} saphenous nerve', [saph[-1], *beside('great saphenous vein', [3, -2, 0], 9, -2)], 0.9, 0.5, N, skin=True)
    ob = net.run(f'{w} obturator nerve', [out['L4'][-1], [40, -98, 910], [40, -118, 870], [43, -130, 846], [48, -136, 822], [50, -130, 770], [44, -120, 700]], 1.3, 0.7, N)
    # The sacral nerves hang down in the canal, leave through the front of the sacrum and join in front of it.
    gate = np.array([46.0, -64, 872])
    s = bone('sacrum')
    roots = []
    for n, z in enumerate((923, 913, 904, 896)):
        face = s[(np.abs(np.abs(s[:, 0]) - 20) < 4) & (np.abs(s[:, 2] - z) < 4)][:, 1].min()
        path = [in_canal(CORD_END + 5, 1.0 + 0.4 * n), *[in_canal(h, 1.0 + 0.7 * n) for h in np.arange(CORD_END - 22, z + 22, -30)], in_canal(z + 10, 5), [16, face + 6, z + 2], [25 - n, face - 3, z - 3]]
        roots.append(net.run(f'{w} {NTH[n]} sacral nerve', path, 1.2, 1.7 - 0.25 * n, N, straight=True))
    sac = f'{w} sacral plexus'
    net.run(sac, [out['L5'][-1], roots[0][-1] + [4, -2, 0], gate], 2.0, 2.4, N)
    for q in roots:
        net.run(sac, [q[-1], gate], 1.7, 2.2, N)
    sci = net.run(f'{w} sciatic nerve', [gate, [66, -54, 846], [80, -58, 812], [84, -66, 740], [84, -70, 650], [84, -62, 560], [84, -54, 510]], 3.6, 3.0, N)
    tib = net.run(f'{w} tibial nerve', [sci[-1], [84, -48, 462], [90, -52, 420], [94, -58, 380], *beside('posterior tibial artery', [5, 3, 0], 1)], 2.4, 1.6, N)
    com = net.run(f'{w} common fibular nerve', [sci[-1], [102, -56, 470], [113, -60, 436], [121, -74, 402], [116, -88, 384]], 2.0, 1.7, N)
    net.run(f'{w} deep fibular nerve', [com[-1], *beside('anterior tibial artery', [4, -1, 0], 2), *beside('dorsal artery of foot', [3, 0, 1], 1)], 1.1, 0.7, N)
    sup = net.run(f'{w} superficial fibular nerve', [com[-1], [120, -86, 320], [117, -90, 220], [112, -98, 140]], 1.2, 1.0, N)
    top = net.run(f'{w} superficial fibular nerve', [sup[-1], [106, -108, 70], [118, -140, 44], [126, -160, 32]], 1.0, 0.8, N, skin=True)
    digits(net, f'{w} superficial fibular nerve', top, side, 0.6, N, foot=True, down=False, sides=(1,))
    net.run(f'{w} sural nerve', [nearest(tib, 440), [96, -36, 400], [100, -30, 260], [110, -36, 110], [120, -52, 42], [140, -110, 26], [152, -150, 16]], 1.1, 0.6, N, skin=True)
    sole = net.run(f'{w} medial plantar nerve', [tib[-1], [90, -86, 22], [98, -124, 15], [108, -150, 11]], 1.2, 0.9, N, straight=True)
    lat = net.run(f'{w} lateral plantar nerve', [tib[-1], [102, -84, 18], [126, -116, 13], [138, -140, 10]], 1.1, 0.8, N, straight=True)
    digits(net, f'{w} medial plantar nerve', sole, side, 0.6, N, foot=True, which=range(3))
    digits(net, f'{w} lateral plantar nerve', lat, side, 0.6, N, foot=True, which=(3, 4))
    net.run(f'{w} pudendal nerve', [roots[2][-1], [50, -62, 852], [52, -74, 828], [38, -92, 806], [16, -116, 800]], 1.1, 0.6, N)
    net.run(f'{w} posterior cutaneous nerve of thigh', [gate, [72, -46, 832], [80, -48, 780], [82, -46, 640], [82, -44, 500]], 1.2, 0.6, N)
    # Head.
    face = nearest([[40, -100, 1452]], 1452)
    knot = np.array([49.0, -112, 1450])
    net.run(f'{w} facial nerve', [[14, -100, 1476], [30, -98, 1470], face, knot], 1.1, 1.1, N, straight=True)
    for stops in ([[56, -124, 1484], [54, -142, 1514]], [[52, -132, 1468], [44, -152, 1482], [34, -162, 1494]], [[50, -132, 1450], [38, -154, 1448], [24, -168, 1450]], [[46, -132, 1428], [38, -150, 1418], [20, -170, 1414]], [[46, -112, 1424], [38, -122, 1398]]):
        net.run(f'{w} facial nerve', [knot, *stops], 0.8, 0.5, N, skin=True)
    tri, hub = f'{w} trigeminal nerve', np.array([20.0, -114, 1484])
    net.run(tri, [[14, -106, 1486], hub], 1.6, 1.8, N, straight=True)
    net.run(tri, [hub, [20, -130, 1497], [20, -150, 1508], [20, -164, 1510], [20, -166, 1520], [22, -162, 1546]], 1.0, 0.5, N, straight=True)
    net.run(tri, [hub, [20, -128, 1480], [22, -146, 1482], [23, -164, 1478], [20, -170, 1466]], 1.1, 0.6, N, straight=True)
    third = net.run(tri, [hub, [25, -115, 1468], [31, -122, 1452]], 1.4, 1.2, N, straight=True)
    net.run(f'{w} inferior alveolar nerve', [third[-1], [36, -130, 1440], [30, -145, 1418], [20, -160, 1411], [15, -170, 1410]], 0.9, 0.6, N, straight=True)
    net.run(f'{w} lingual nerve', [third[-1], [27, -132, 1432], [19, -142, 1418], [10, -156, 1419]], 0.9, 0.5, N, straight=True)
    net.run(f'{w} hypoglossal nerve', [[12, -96, 1456], [26, -99, 1440], [30, -108, 1416], [22, -122, 1410], [10, -138, 1412]], 0.9, 0.6, N)
    net.run(f'{w} accessory nerve', [[17, -95, 1458], [32, -88, 1440], [44, -78, 1412], [50, -62, 1376], [60, -48, 1340], [62, -38, 1300]], 1.0, 0.7, N)
    # To the muscles that turn the eye, to the ear, to the throat and to the nose.
    eye = solid_points('eyeball')
    eye = eye[eye[:, 0] * side > 0] * [side, 1, 1]
    globe = (eye.min(0) + eye.max(0)) / 2
    door = np.array([17.0, -128, globe[2] - 1])
    for title, start, off, r in (('oculomotor', [4, -110, 1497], [0, 6, -13], 0.9), ('trochlear', [9, -98, 1497], [-3, 4, 14], 0.5), ('abducens', [3, -109, 1479], [13, 6, 0], 0.6)):
        net.run(f'{w} {title} nerve', [start, [12, -118, 1490], door, (door + globe + off) / 2 + np.array(off) * 0.3, globe + off], r, r * 0.7, N, straight=True)
    net.run(f'{w} vestibulocochlear nerve', [[12, -101, 1474], [18, -102, 1473], [24, -103, 1473]], 1.1, 0.9, N, straight=True)
    net.run(f'{w} glossopharyngeal nerve', [[14, -98, 1464], [23, -99, 1450], [26, -108, 1432], [18, -122, 1418]], 0.8, 0.5, N)
    net.run(f'{w} olfactory tract', [[7, -132, 1507], [5, -146, 1509], [4, -158, 1510]], 1.2, 1.7, N, straight=True)
    net.run(f'{w} greater occipital nerve', [out['C2'][-1], [16, -58, 1430], [16, -44, 1462], [24, -36, 1500], [28, -40, 1536]], 0.9, 0.5, N)


def middle():
    """Vessels that lie in the middle or on one side only."""
    net = Net(1)
    mean = lambda name, z: solid_points(name)[np.abs(solid_points(name)[:, 2] - z) < 4].mean(0)
    net.run('Basilar artery', [[0, -112, 1469], [0, -121, 1478], [0, -124, 1498]], 1.7, 1.5, A, straight=True)
    net.run('Anterior communicating artery', [[-3, -138, 1506], [3, -138, 1506]], 0.7, 0.7, A, straight=True)
    net.run('Superior sagittal sinus', [[0, -47, 1492], *skull_roof()], 2.6, 1.4, V, straight=True)
    posterior_veins(net)
    # Gut.
    colon = solid_points('colon')
    at = lambda *q: colon[np.linalg.norm(colon - q, axis=1).argmin()]
    sma, ima = solid_points('superior mesenteric artery'), solid_points('inferior mesenteric artery')
    smv = solid_points('superior mesenteric vein')
    end, low = sma[sma[:, 2] < sma[:, 2].min() + 4].mean(0), ima[ima[:, 2] < ima[:, 2].min() + 4].mean(0)
    drain = smv[smv[:, 2] < smv[:, 2].min() + 4].mean(0)
    stem = net.run('Superior mesenteric artery (lower part)', [end, [-4, -158, 1022], [-22, -156, 992], [-40, -150, 970]], 2.0, 1.1, A)
    vein = net.run('Superior mesenteric vein (lower part)', [drain, [-10, -157, 1022], [-28, -155, 992], [-46, -149, 970]], 2.4, 1.2, V)
    for title, z, goal in (('Middle colic artery', 1046, at(-10, -170, 1040)), ('Right colic artery', 1016, at(-70, -140, 1020)), ('Ileocolic artery', 980, at(-70, -140, 960))):
        net.run(title, [nearest(stem, z), (nearest(stem, z) + goal) / 2 + [0, -3, 0], goal], 1.2, 0.7, A)
        net.run(title.replace('artery', 'vein'), [nearest(vein, z), (nearest(vein, z) + goal) / 2 + [0, 1, -4], goal + [0, 0, -4]], 1.4, 0.8, V)
    # The branches to the small bowel fan out from the left side of the stem.
    for i, z in enumerate(np.linspace(1040, 985, 7)):
        a = nearest(stem, z)
        reach = np.radians(np.interp(i, [0, 6], [20, 110]))
        goal = a + 48 * np.array([np.cos(reach), 0, -np.sin(reach)]) + [0, -4, 0]
        net.run('Arteries of small bowel', [a, (a + goal) / 2 + [0, -4, 0], goal], 0.9, 0.5, A)
        b = nearest(vein, z)
        net.run('Veins of small bowel', [b, (b + goal) / 2 + [0, 2, -4], goal + [0, 2, -3]], 1.0, 0.6, V)
    left = at(70, -130, 1010)
    net.run('Left colic artery', [nearest(ima, 1000), [36, -140, 1004], left], 1.1, 0.7, A)
    net.run('Sigmoid arteries', [low, [28, -140, 940], at(40, -140, 920)], 1.0, 0.6, A)
    rect = solid_points('rectum')
    top = rect[rect[:, 2] > rect[:, 2].max() - 6].mean(0)
    net.run('Superior rectal artery', [low, [8, -120, 940], top + [0, 6, -4], top + [0, 8, -30]], 1.1, 0.6, A)
    net.run('Inferior mesenteric vein', [low + [4, 2, 0], [20, -140, 1000], [18, -134, 1050], mean('splenic vein', 1080) + [4, 0, 0]], 1.3, 1.6, V)
    return [(k, t, np.concatenate([sweep(p, np.linspace(a, b, 12)) for p, a, b in lines])) for (k, t), lines in net.made.items()]


def skull_roof():
    """Along the inside of the skull, just above the gap between the halves of the brain."""
    brain = np.concatenate([solid_points(p[1])[::5] for p in solids() if p[2] == 'brain'])
    brain = brain[np.abs(brain[:, 0]) < 14]
    out = []
    for a in np.radians(np.arange(20, 150, 14)):
        d = np.array([np.cos(a), np.sin(a)])
        q = brain[:, 1:] - [-96, 1520]
        r = np.linalg.norm(q, axis=1)
        close = (q @ d) / np.maximum(1e-6, r) > 0.985
        out.append([0, *(np.array([-96, 1520]) + d * (r[close].max() + 0.5))])
    return out


def liver():
    """The vessels in a real woman's liver, moved to where they lie in this one, and joined to her main vessels."""
    from female import scene
    from ways import resample as again
    theirs = scene('VH_F_Liver', 'capsule_of_the_liver').reshape(-1, 3)
    ours = solid_points('liver')
    a, b, c, d = theirs.min(0), theirs.max(0), ours.min(0), ours.max(0)
    move = lambda q: c + (q - a) / (b - a) * (d - c)
    out, places = [], {}
    for pattern, title, kind in (('hepatic_portal_vein', 'Portal vein', V), ('left_branch_of_portal_vein', 'Left branch of portal vein', V), ('right_branch_of_portal_vein', 'Right branch of portal vein', V),
                                 ('right_hepatic_vein', 'Right hepatic vein', V), ('left_hepatic_vein', 'Left hepatic vein', V), ('middle_hepatic_vein', 'Middle hepatic vein', V),
                                 ('proper_hepatic_artery', 'Proper hepatic artery', A), ('^left_hepatic_artery', 'Left hepatic artery', A), ('^right_hepatic_artery', 'Right hepatic artery', A), ('segmental_right_hepatic', 'Segmental arteries of liver', A),
                                 ('cystic_artery', 'Cystic artery', A), ('cystic_vein', 'Cystic vein', V)):
        t = move(scene('VH_F_Blood_Vasculature', pattern).reshape(-1, 3))
        places[title] = t
        out.append([kind, title, t.reshape(-1, 3, 3)])
    net = Net(1)
    low = lambda title: (lambda q: q[q[:, 2] < q[:, 2].min() + 4].mean(0))(places[title])
    splenic = solid_points('splenic vein')
    meet = splenic[splenic[:, 0] < splenic[:, 0].min() + 5].mean(0)
    net.run('Portal vein', [meet, (meet + low('Portal vein')) / 2, low('Portal vein')], 3.6, 3.4, V, straight=True)
    common = solid_points('common hepatic artery')
    tip = common[common[:, 0] < common[:, 0].min() + 3].mean(0)
    net.run('Proper hepatic artery', [tip, low('Proper hepatic artery')], 1.6, 1.5, A, straight=True)
    cava = solid_points('inferior vena cava')
    cava = cava[cava[:, 2] > 1130]
    for title in ('Right hepatic vein', 'Left hepatic vein', 'Middle hepatic vein'):
        q = places[title]
        i = np.linalg.norm(q[:, None, :] - cava[None, ::40], axis=2)
        m, n = np.unravel_index(i.argmin(), i.shape)
        net.run(title, [q[m], cava[::40][n]], 2.4, 2.8, V, straight=True)
    for (kind, title), lines in net.made.items():
        next(p for p in out if p[1] == title)[2] = np.concatenate([next(p for p in out if p[1] == title)[2], *[sweep(p, np.linspace(x, y, 8)) for p, x, y in lines]])
    return [tuple(p) for p in out]


PARTS = ((limb, (1,)), (limb, (-1,)), middle, liver)
