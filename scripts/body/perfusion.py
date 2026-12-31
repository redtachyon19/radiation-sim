"""Synthetic distal blood vessels for the full-body 3D layer.

Keep existing segmented vessels as roots. All geometry is in body millimetres.
Targets, skin clearance and routing costs come from the fitted anatomy.
"""
import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from skimage.graph import MCP_Geometric

from parts import weld
from place import depth, CORNER, CELL as SKIN_STEP
from ways import CELL, LOW, SIZE, coarse, solids, ground, ease, resample, sweep


def territories():
    # A territory has independent arterial and venous parents. Portal inflow
    # and hepatic venous return are deliberately separate.
    for lobe, count in [('upper lobe of left lung', 90), ('lower lobe of left lung', 90),
                        ('upper lobe of right lung', 78), ('middle lobe of lung', 42),
                        ('lower lobe of right lung', 92)]:
        yield lobe, 'pulmonary artery', 'pulmonary vein', count, 'lung'
    yield 'liver', 'right hepatic artery|left hepatic artery|segmental arteries of liver', 'left hepatic vein|middle hepatic vein|right hepatic vein', 94, 'solid'
    yield 'liver', '', 'left branch of portal vein|right branch of portal vein', 76, 'portal'
    yield 'wall of heart', 'anterior interventricular branch of left coronary artery|circumflex branch of left coronary artery|marginal branch of right coronary artery|posterior interventricular branch of right coronary artery', 'great cardiac vein|middle cardiac vein|set of anterior cardiac veins', 47, 'wall'
    yield 'spleen', 'splenic artery', 'splenic vein', 34, 'solid'
    yield 'pancreas', 'splenic artery|superior mesenteric artery', 'splenic vein|superior mesenteric vein', 28, 'solid'
    yield 'stomach', 'left gastric artery|splenic artery', 'splenic vein|portal vein', 38, 'wall'
    yield 'gallbladder', 'cystic artery', 'cystic vein', 9, 'wall'
    yield 'urinary bladder', 'left internal iliac artery|right internal iliac artery', 'left internal iliac vein|right internal iliac vein', 18, 'wall'
    yield 'duodenum', 'superior mesenteric artery', 'superior mesenteric vein', 12, 'wall'
    yield 'colon', 'right colic artery|left colic artery|middle colic artery|sigmoid arteries|ileocolic artery', 'right colic vein|inferior mesenteric vein|middle colic vein|ileocolic vein', 54, 'wall'
    for name in ('jejunum', 'ileum'):
        yield name, 'arteries of small bowel', 'veins of small bowel', 45, 'wall'
    yield 'diaphragm', 'left internal thoracic artery|right internal thoracic artery', 'left internal thoracic vein|right internal thoracic vein', 20, 'muscle'
    yield 'cerebellum', 'basilar artery|left vertebral artery|right vertebral artery', 'left transverse and sigmoid sinus|right transverse and sigmoid sinus', 32, 'solid'
    for side in ('left', 'right'):
        def local(names):
            return '|'.join(side+' '+n for n in names.split('|'))

        yield side+' kidney', side+' renal artery', side+' renal vein', 40, 'solid'
        yield side+' cerebral hemisphere', side+' middle cerebral artery|'+side+' anterior cerebral artery|'+side+' posterior cerebral artery', 'superior sagittal sinus|'+side+' transverse and sigmoid sinus', 68, 'brain'
        for muscle, artery, vein in [
            ('sternocostal part of @ pectoralis major', 'lateral thoracic artery|internal thoracic artery', 'internal thoracic vein|axillary vein'),
            ('acromial part of @ deltoid', 'posterior circumflex humeral artery', 'posterior circumflex humeral vein'),
            ('@ latissimus dorsi', 'thoracodorsal artery', 'thoracodorsal vein'),
            ('@ rectus abdominis', 'superior epigastric artery|inferior epigastric artery', 'epigastric vein'),
            ('@ external oblique', 'intercostal arteries|lumbar arteries', 'intercostal veins'),
            ('long head of @ biceps brachii', 'brachial artery', 'brachial vein'),
            ('long head of @ triceps brachii', 'deep artery of arm', 'brachial vein'),
            ('@ brachioradialis', 'radial artery', 'radial vein'),
            ('@ flexor digitorum profundus', 'ulnar artery', 'ulnar vein'),
            ('@ rectus femoris', 'lateral circumflex femoral artery', 'femoral vein'),
            ('@ vastus lateralis', 'lateral circumflex femoral artery|perforating artery', 'perforating vein'),
            ('@ vastus medialis', 'femoral artery', 'femoral vein'),
            ('long head of @ biceps femoris', 'perforating artery', 'perforating vein'),
            ('medial head of @ gastrocnemius', 'popliteal artery', 'popliteal vein'),
            ('lateral head of @ gastrocnemius', 'popliteal artery', 'popliteal vein'),
            ('@ soleus', 'posterior tibial artery|fibular artery', 'posterior tibial vein|fibular vein'),
            ('@ tibialis anterior', 'anterior tibial artery', 'anterior tibial vein')]:
            yield muscle.replace('@', side), local(artery), local(vein), 9, 'muscle'
        for muscle, vein in [
            ('long head of @ biceps brachii', 'cephalic vein|basilic vein'),
            ('@ brachioradialis', 'cephalic vein|median vein of forearm'),
            ('@ vastus medialis', 'great saphenous vein'),
            ('medial head of @ gastrocnemius', 'great saphenous vein|small saphenous vein')]:
            yield muscle.replace('@', side), '', local(vein), 6, 'superficial'


    for side in ('left', 'right'):
        for muscle, artery, vein in [
            ('@ infraspinatus muscle', 'circumflex scapular artery', 'circumflex scapular vein'),
            ('@ serratus anterior', 'lateral thoracic artery', 'thoracodorsal vein'),
            ('transverse part of @ trapezius', 'thyrocervical trunk', 'external jugular vein'),
            ('@ sternocleidomastoid', 'occipital artery', 'external jugular vein'),
            ('@ semitendinosus', 'perforating artery', 'perforating vein'),
            ('@ adductor magnus', 'deep femoral artery', 'deep femoral vein'),
            ('@ fibularis longus', 'fibular artery', 'fibular vein'),
            ('@ extensor digitorum', 'posterior interosseous artery', 'posterior interosseous vein')]:
            yield muscle.replace('@', side), side+' '+artery, side+' '+vein, 7, 'muscle'


def skin_depth(p):
    return ndi.map_coordinates(depth(False)[0], ((p - CORNER) / SKIN_STEP - .5).T, order=1, mode='nearest')


def sample(field, p):
    return ndi.map_coordinates(field, ((p - LOW) / CELL - .5).T, order=1, mode='nearest')


def grow(part, roots, count, mode, rng, blocked):
    """Trace a minimum-cost forest, merging each new twig into a smoothed parent."""
    box, mask = coarse(part, .25)
    if mode == 'brain':
        # Work only on this hemisphere. Retain the ventricles as exclusions.
        x = LOW[0] + (np.arange(box[0].start, box[0].stop) + .5)*CELL
        mask[(x < 0) if part[1].startswith('left') else (x >= 0)] = False
    base = np.array([s.start for s in box])
    size = np.array(mask.shape)
    # Limit seeds to parent triangles near this organ. Their centres are
    # exact attachment points on the source mesh, including small branches.
    roi = (LOW + (base + size * .5) * CELL)
    roots = roots[(np.abs(roots - roi) < size * CELL / 2 + 75).all(1)]
    if not len(roots) or not mask.any():
        raise ValueError('No local supply for '+part[1])
    tree = cKDTree(LOW + (base + np.argwhere(mask) + .5) * CELL)
    roots = roots[sample(ground()[2], roots) > 2.4]
    if not len(roots):
        raise ValueError('All parent faces too close to bone for '+part[1])
    gap = tree.query(roots)[0]
    roots = roots[gap < gap.min() + (5 if mode == 'muscle' else 8)]
    # Allow short incoming pedicles. Once inside, prefer the organ itself.
    cells = np.floor((roots - LOW) / CELL).astype(int)
    lo = np.maximum(0, np.minimum(base, cells.min(0)) - 4)
    hi = np.minimum(SIZE, np.maximum(base + size, cells.max(0) + 1) + 4)
    crop = tuple(map(slice, lo, hi))
    region = np.zeros(hi - lo, bool)
    region[tuple(map(slice, base-lo, base-lo+size))] = mask
    if mode == 'muscle':
        region = ndi.binary_closing(region, iterations=2)
        # Do not choose a terminal in a gap filled solely for routing.
        original = np.zeros_like(region)
        original[tuple(map(slice, base-lo, base-lo+size))] = mask
    inside = ndi.distance_transform_edt(region) * CELL
    outside = ndi.distance_transform_edt(~region) * CELL
    deep, shallow, bone = ground()
    wall = mode == 'wall'
    surface = mode == 'superficial'
    # On the wall of a hollow organ, do not take shortcuts across its lumen.
    if surface:
        costs = 1 + .6 * shallow[crop] + .45 * np.abs(outside - 4) + 3 * inside
        candidates = (outside > 0) & (outside <= 8) & (shallow[crop] < 7)
    else:
        costs = np.where(region, 1 + (np.maximum(inside-3, 0)*2 if wall else 1.8/(inside+.1)),
                         6 + .7 * deep[crop] + np.minimum(outside, 10))
        candidates = (inside >= (2 if wall or mode == 'muscle' else 4))
        if wall:
            candidates &= inside <= 4
    if mode == 'muscle':
        candidates &= original
    costs += np.maximum(4 - bone[crop], 0)*5
    costs += blocked[crop]
    costs[bone[crop] < 1] = -1
    # Small smooth variations keep paired trees from following identical paths.
    noise = ndi.gaussian_filter(rng.standard_normal(region.shape).astype('f'), 1.7)
    costs *= np.clip(1 + noise * 2, .65, 1.4)
    # Prefer a few well separated entry points, then split distally.
    valid = costs[tuple((cells-lo).T)] > 0
    roots, cells = roots[valid], cells[valid]
    if not len(roots):
        raise ValueError(part[1])
    limit = {'lung': 22, 'muscle': 3, 'superficial': 2, 'wall': 12}.get(mode, 7)
    centre = roi.copy()
    if mode in ('muscle', 'superficial'):
        centre[2] += .24 * size[2] * CELL
    selected = [np.linalg.norm(roots-centre, axis=1).argmin()]
    separation = np.full(len(roots), np.inf)
    while len(selected) < limit:
        separation = np.minimum(separation, np.linalg.norm(roots-roots[selected[-1]], axis=1))
        if separation.max() < 10:
            break
        selected.append(separation.argmax())
    roots = roots[selected]
    anchors = {tuple(cell-lo): pt for cell, pt in zip(cells[selected], roots)}
    directions = {}
    solver = MCP_Geometric(costs)
    dist, _ = solver.find_costs(list(anchors))
    options = np.argwhere(candidates & (bone[crop] > 3) & np.isfinite(dist))
    if not len(options):
        return []
    if len(options) > 4000:
        options = options[rng.choice(len(options), 4000, replace=False)]
    world = LOW + (options + lo + .5)*CELL
    score = cKDTree(roots).query(world)[0]
    if mode in ('muscle', 'wall'):
        score *= np.clip(inside[tuple(options.T)] / 4, .5, 1)
    paths = []
    tangent_at = {}
    for _ in range(count * (24 if count < 15 else 4)):
        if len(paths) >= count or score.max() < 6:
            break
        idx = int(score.argmax())
        score[idx] = 0
        trace = solver.traceback(tuple(options[idx]))
        # Keep the last shared cell. Map this junction onto the parent's
        # final geometry, not the raw voxel stair steps.
        fork = next(i for i in reversed(range(len(trace))) if tuple(trace[i]) in anchors)
        keys = trace[fork:]
        if len(keys) < 4:
            continue
        raw = LOW + (np.array(keys) + lo + .5) * CELL
        raw[0] = anchors[tuple(keys[0])]
        direction = directions.get(tuple(keys[0]), raw[0] - roi)
        # Nearby routes can share a stem even if their voxel traces miss
        # one another. Split at a real ring centre, never in free space.
        if paths and mode in ('solid', 'lung', 'brain', 'portal', 'wall'):
            available = np.vstack([line[2:-1] for line, _ in paths])
            if len(available):
                gap, ix = cKDTree(available).query(raw)
                reach = 7 if wall else 13
                forks = np.where((gap < reach) & (np.arange(len(raw)) < len(raw)-3))[0]
                if len(forks):
                    j = forks[-1]
                    start = available[ix[j]]
                    cut = min(len(raw)-3, j + int(gap[j]/4))
                    raw, keys = raw[cut:], keys[cut:]
                    raw[0] = start
                    direction = tangent_at[tuple(start)]
        # Relax grid directions in continuous space. At a fork, follow the
        # existing parent tangent briefly before curving out into the tissue.
        p = ease(raw, min(8, len(raw)*.36))
        t = np.linspace(0, 1, len(p))[:, None]
        chord = raw[-1] - raw[0]
        length = np.linalg.norm(chord)
        if length < 6:
            continue
        unit = chord / length
        lateral = direction - unit * (unit @ direction)
        lateral /= max(1e-5, np.linalg.norm(lateral))
        bend = min(5, .13*length)
        arc = raw[0] + t*chord + 6*t*(1-t)**2*bend*lateral
        mix = np.minimum(.77, 11/length)
        p = (1-mix)*p + mix*arc
        p[[0,-1]] = raw[[0,-1]]
        if sample(bone, p).min() < 1.15:
            p = ease(raw, 2.0)
            p[[0,-1]] = raw[[0,-1]]
        # Filter the final ring spacing as well as the fine route. In
        # particular, avoid abrupt bends where paths leave a tight gap.
        p = ease(p, 1.65)
        p[[0,-1]] = raw[[0,-1]]
        if sample(bone, p).min() < 1.6 or skin_depth(p).min() < 1.7:
            continue
        # Reject a smoothed segment if it exits a concave lobe after entry.
        local = ((p - LOW) / CELL - lo - .5).T
        off = ndi.map_coordinates(outside, local, order=1, mode='nearest')
        if not surface and off[np.argmax(off < 1):].max() > (7 if mode == 'muscle' else 6 if wall else 3.5):
            continue
        if surface and (skin_depth(p).max() > 18 or ndi.map_coordinates(inside, local, order=1).max() > 2):
            continue
        radius = np.clip(len(p)*.011, .36, 1.1 if mode in ('solid','lung','portal') else .72)
        p = resample(p, 1.6)
        if sample(blocked, p).max() > 40:
            continue
        if np.linalg.norm(p[-1]-p[0]) < 5:
            continue
        edges = np.diff(p, axis=0)
        edges /= np.maximum(.0001, np.linalg.norm(edges, axis=1)[:, None])
        if np.min((edges[1:]*edges[:-1]).sum(axis=1)) < .9:
            continue
        tangents = np.gradient(p, axis=0)
        tangent_at.update((tuple(q), t) for q, t in zip(p, tangents))
        _, near = cKDTree(p).query(raw)
        for key, j in zip(keys[1:], near[1:]):
            anchors[tuple(key)] = p[j]
            directions[tuple(key)] = tangents[j]
        if mode in ('solid', 'portal', 'lung', 'brain'):
            radius = np.clip(.34 + length*.012, .42, 1.15)
        paths.append((p, radius))
        score = np.minimum(score, cKDTree(p).query(world)[0])
    return paths


def refine_trunks(parts):
    """Round the coarse pulmonary triangles once before selecting new roots."""
    for kind, title, points, faces, color in parts:
        if title.lower() not in ('pulmonary artery', 'pulmonary vein'):
            yield kind, title, points, faces, color
            continue
        # Loop subdivision uses a shared vertex on each edge. Keep open
        # boundary vertices fixed at the heart and at any cut surfaces.
        f = faces.astype(np.int32)
        edges = np.stack((f, np.roll(f, -1, axis=1)), axis=-1).reshape(-1, 2)
        pairs, inverse, counts = np.unique(np.sort(edges, axis=1), axis=0,
                                            return_inverse=True, return_counts=True)
        inverse = inverse.ravel()
        mid = points[pairs].mean(axis=1)
        opposite = np.zeros_like(mid)
        np.add.at(opposite, inverse, points[np.roll(f, 1, axis=1).ravel()])
        shared = counts == 2
        mid[shared] = .75*mid[shared] + .125*opposite[shared]
        a, b = pairs.T
        total = np.zeros_like(points)
        np.add.at(total, a, points[b])
        np.add.at(total, b, points[a])
        degree = np.bincount(pairs.ravel(), minlength=len(points))
        smooth = .625*points + .375*total/np.maximum(degree, 1)[:, None]
        fixed = pairs[~shared].ravel()
        smooth[fixed] = points[fixed]
        e = inverse.reshape(-1, 3) + len(points)
        triangles = np.stack([f, e, np.roll(e, 1, axis=1)], axis=-1)
        yield kind, title, np.vstack([smooth, mid]), np.vstack([triangles.reshape(-1, 3), e]), color


def branches(parts):
    """Yield standard layer meshes. Supply comes only from existing vessels."""
    by_name = {p[1]: p for p in solids()}
    for side in ('left','right'):
        white = by_name['white matter structure of cerebral hemisphere']
        name = side+' cerebral hemisphere'
        by_name[name] = (white[0], name, *white[2:])
    sources = {(kind, name.lower()): points[faces].mean(axis=1)
               for kind, name, points, faces, _ in parts if kind in ('arteries', 'veins')}
    blocked = np.zeros(SIZE, np.uint8)
    for part in by_name.values():
        if part[2] in ('bronchi', 'trachea', 'eyes'):
            box, mask = coarse(part, .15)
            blocked[box][mask] = 90
    for i, (name, arteries, veins, count, mode) in enumerate(territories()):
        for j, (kind, names) in enumerate([('arteries', arteries), ('veins', veins)]):
            if not names:
                continue
            roots = np.vstack([sources[kind, n] for n in names.split('|')])
            paths = grow(by_name[name], roots, count, mode, np.random.default_rng(314+i*2+j), blocked)
            if not paths:
                raise ValueError(f'No {kind} routed for {name}')
            for p, _ in paths:
                idx = ((p - LOW)/CELL).astype(int)
                blocked[tuple(idx.T)] = np.maximum(9, blocked[tuple(idx.T)])
            label = {'superficial':'superficial veins', 'portal':'portal branches'}.get(mode, kind)
            title = (name + ' — ' + label).capitalize()
            # sweep follows the voxelizer's inward winding. Reverse every
            # face for the renderer, including both end caps.
            tubes = [sweep(p, [r, .74*r, .24], around=6, step=1.6)[:, ::-1] for p, r in paths]
            points, faces = weld(np.concatenate(tubes))
            print(title, len(paths), len(points), flush=True)
            yield kind, title, points, faces, None
