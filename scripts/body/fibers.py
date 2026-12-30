"""Which way the fibers of each muscle run, and where it turns into tendon. Every point gets a position that stays the same along its fiber
and changes from one fiber to the next, so that a pattern drawn from it comes out as fibers."""
import re
from functools import lru_cache

import numpy as np
from scipy import sparse
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree

import bones
from parts import SEX
from place import man

# How far out along the body a bone lies. Fibers run from the lowest of these that a muscle touches to the highest.
CHAIN = ((r'vertebra|atlas|axis|sacrum|coccyx', 0), (r'\brib$|sternum|manubrium|xiphoid|costal|occipital|parietal', 1), (r'hip bone', 2), (r'clavicle|scapula', 3),
         (r'humerus|femur', 4), (r'radius$|ulna$|tibia|fibula|patella|mandible', 5), (r'.', 6))
# Wide muscles start along a whole line of bone. The others run from one end to the other.
BROAD = r'trapezius|latissimus|pectoralis|deltoid|serratus|rhomboid|gluteus|temporalis|subscapularis|infraspinatus|supraspinatus|iliacus|adductor magnus|adductor minimus|obturator|pronator quadratus|levator scapulae|popliteus|quadratus'
RINGS = r'orbicularis|anal sphincter|puborectalis'
FACE = r'frontalis|occipitalis|temporoparietalis|zygomaticus|levator (anguli|labii)|depressor|risorius|nasalis|procerus|corrugator|mentalis|buccinator|platysma'
LONG = r'extensor|flexor|abductor pollicis longus|palmaris longus|fibularis|tibialis|soleus|gastrocnemius|plantaris|brachioradialis'
SHORT = r'(digitorum|hallucis) brevis|flexor pollicis brevis|accessorius|digiti minimi brevis'
# How much a fiber of the trunk wall runs forward and how much it runs up.
SLANTS = ((r'external oblique', 0.6, -0.8), (r'internal oblique', 0.75, 0.6), (r'transversus abdominis', 1.0, 0.0), (r'external intercostal', 0.7, -0.7),
          (r'(internal|innermost) intercostal|transversus thoracis', -0.7, -0.7))


@lru_cache
def bone_kind(name):
    from parts import source_parts
    return next(kind for _, title, kind in source_parts() if title == name and kind in bones.KINDS)


@lru_cache
def skeleton():
    names = [n for n in bones.files() if not re.search(r'tooth|gingiva|disk|nasal', n)]
    place = bones.place_bone if SEX == 'female' else lambda name, points: man(name, bone_kind(name), points.astype(float))
    clouds = [place(n, bones.cloud(n)[::3]) for n in names]
    level = [next(k for pattern, k in CHAIN if re.search(pattern, n)) for n in names]
    return cKDTree(np.concatenate(clouds)), np.repeat(level, [len(c) for c in clouds])


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


@lru_cache
def cuffs():
    """The wrists and ankles, and the way on from each into the hand or down to the foot."""
    from human import joint, person
    find = lambda n: joint(person(SEX), n)
    out = []
    for side in 'LR':
        wrist, knuckle = find(f'wrist.{side} head'), find(f'finger3-1.{side} head')
        out.append(('arm', wrist, (knuckle - wrist) / np.linalg.norm(knuckle - wrist)))
        out.append(('leg', find(f'foot.{side} head'), np.array([0, 0, -1.0])))
    return out


def past_cuff(points, title):
    """The long muscles of the forearm and the lower leg reach the fingers and toes as tendons."""
    leg = re.search(r'foot|hallucis|digitorum longus|fibularis|tibialis|soleus|gastrocnemius|plantaris', title)
    side = 'R' if points[:, 0].mean() < 0 else 'L'
    _, start, way = cuffs()[('LR'.index(side)) * 2 + bool(leg)]
    return step(-75, -35, (points - start) @ way) if leg else step(-50, -10, (points - start) @ way)


class Surface:
    def __init__(self, points, faces):
        a, b, c = (points[faces[:, k]] for k in range(3))
        n = np.cross(b - a, c - a)
        double = np.maximum(1e-6, np.linalg.norm(n, axis=1))
        self.area, self.normal = double / 2, n / double[:, None]
        rows = np.repeat(np.arange(3 * len(faces)), 3)
        columns = np.repeat(faces, 3, axis=0).ravel()
        slopes = np.stack([np.cross(self.normal, e) / double[:, None] for e in (c - b, a - c, b - a)], 2)
        self.slope = sparse.csr_matrix((slopes.ravel(), (rows, columns)), (3 * len(faces), len(points)))
        self.middle = (a + b + c) / 3
        self.count = len(points)

    def gradient(self, u):
        return (self.slope @ u).reshape(-1, 3, *u.shape[1:])

    def solve(self, spread, right, fixed=None, values=None):
        """Finds the smoothest values for the given stiffness of each face."""
        blocks = sparse.bsr_matrix((spread * self.area[:, None, None], np.arange(len(spread)), np.arange(len(spread) + 1)))
        matrix = self.slope.T @ blocks @ self.slope + 1e-7 * sparse.identity(self.count)
        if fixed is not None:
            hold = sparse.diags(np.where(fixed, 1e4, 0))
            matrix, right = matrix + hold, right + 1e4 * np.where(fixed, values, 0)
        return splu(matrix.tocsc()).solve(right)


def cut(points, faces, keep):
    """Cuts a surface along the line where the given value passes zero, and keeps the side above it."""
    points, extra, made, out = points.copy(), [], {}, []
    count = len(points)
    for face in faces:
        inside = keep[face] > 0
        if inside.all():
            out.append(face)
        if inside.all() or not inside.any():
            continue
        ring = []
        for a, b in zip(face, np.roll(face, -1)):
            if keep[a] > 0:
                ring.append(a)
            if (keep[a] > 0) != (keep[b] > 0):
                key = (min(a, b), max(a, b))
                if key not in made:
                    t = keep[a] / (keep[a] - keep[b])
                    made[key] = count + len(extra)
                    extra.append(points[a] + t * (points[b] - points[a]))
                ring.append(made[key])
        out += [[ring[0], ring[k], ring[k + 1]] for k in range(1, len(ring) - 1)]
    return np.concatenate([points, np.array(extra).reshape(-1, 3)]), np.array(out)


def beside(points, belly):
    """How far each point lies outside the edge of the belly muscles, and how far in front of their middle."""
    x, y, z = points.T
    mine = belly[belly[:, 0] * np.sign(x.mean()) > 0]
    rows = np.arange(mine[:, 2].min() + 6, mine[:, 2].max(), 12)
    near = [mine[np.abs(mine[:, 2] - r) < 9] for r in rows]
    soft = lambda v: np.interp(z, rows, np.convolve(np.pad(v, 2, mode='edge'), np.ones(5) / 5, 'valid'))
    return np.abs(x) - soft([np.abs(m[:, 0]).max() for m in near]), y - soft([np.median(m[:, 1]) for m in near]), rows


def open_sheath(points, faces, belly):
    """In front of the belly muscles the wall is only a thin white sheet. It is cut away here, as in an atlas, so that they can be seen."""
    out, back, rows = beside(points, belly)
    return cut(points, faces, np.max([out + 1, back - 4, rows[0] - points[:, 2], points[:, 2] - rows[-1] + 6], 0))


@lru_cache
def heights():
    place = bones.place_bone if SEX == 'female' else lambda name, points: man(name, bone_kind(name), points.astype(float))
    middle = lambda n: place(n, bones.cloud(n)).mean(0)[2]
    return [middle(n) for n in ('sacrum', 'fifth lumbar vertebra', 'third lumbar vertebra', 'eleventh thoracic vertebra', 'sixth thoracic vertebra', 'first thoracic vertebra', 'fifth cervical vertebra')]


def white(points, title, belly):
    """The white sheets that join muscles to each other: down the spine, the diamond over the small of the back, and around the abs."""
    x, y, z = np.abs(points[:, 0]), points[:, 1], points[:, 2]
    sacrum, hips, waist, rib, shoulders, nape, neck = heights()
    if re.search('trapezius', title):
        return step(4, -4, x - np.interp(z, [rib, rib + 40, shoulders, nape, neck, neck + 60], [9, 6, 6, 21, 8, 6]))
    if re.search('latissimus|serratus posterior inferior|gluteus maximus|longissimus thoracis|iliocostalis lumborum|multifidus|spinalis thoracis', title):
        return step(5, -5, x - np.interp(z, [sacrum - 45, sacrum + 10, hips + 10, waist, rib, rib + 60], [2, 24, 52, 40, 10, 3])) * (y > -88)
    if re.search('(external|internal) oblique|transversus abdominis', title):
        out, back, rows = beside(points, belly)
        return step(7, 3, out) * step(rows[0] - 5, rows[0] + 10, z) * step(rows[-1] + 4, rows[-1] - 12, z) * (back < 25)
    return np.zeros(len(points))


def piece(points, faces, title):
    """One connected piece of a muscle."""
    surface = Surface(points, faces)
    edges = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    length = np.maximum(1e-3, np.linalg.norm(points[edges[:, 0]] - points[edges[:, 1]], axis=1))
    graph = sparse.coo_matrix((length, edges.T), (len(points),) * 2).tocsr()
    path = lambda start: dijkstra(graph, directed=False, indices=start, min_only=True)
    one = path([int(np.argmax(np.linalg.norm(points - points.mean(0), axis=1)))])
    one = path([int(one.argmax())])
    two = path([int(one.argmax())])
    along = (one - two) / max(1e-6, one.max())
    tendon = np.zeros(len(points))
    side = np.sign(points[:, 0].mean())
    slant = next((s[1:] for s in SLANTS if re.search(s[0], title)), None)
    if re.search(RINGS, title):
        spread = points - (points.min(0) + points.max(0)) / 2
        axis = np.linalg.svd(spread, full_matrices=False)[2][2]
        way = np.cross(axis, surface.middle - (points.min(0) + points.max(0)) / 2)
    elif slant:
        out = surface.middle - [0, -95, 0]
        forward = np.stack([side * out[:, 1], -side * out[:, 0], 0 * out[:, 0]], 1)
        way = slant[0] * forward / np.linalg.norm(forward, axis=1)[:, None] + slant[1] * np.array([0, 0, 1])
    else:
        low, high = along < np.quantile(along, 0.04), along > np.quantile(along, 0.96)
        if title == 'diaphragm':
            top = points[points[:, 2].argmax()]
            reach = np.linalg.norm((points - top)[:, :2] * [0.7, 1], axis=1)
            low, high = reach < 30, reach > np.quantile(reach, 0.93)
            tendon = step(46, 34, reach)
        elif re.search(BROAD, title):
            tree, level = skeleton()
            near, at = tree.query(points)
            touch = near < 5
            levels = level[at]
            if touch.any() and levels[touch].min() < levels[touch].max():
                low, high = touch & (levels == levels[touch].min()), touch & (levels == levels[touch].max())
                if low.sum() < 4 or high.sum() < 4:
                    low, high = along < np.quantile(along, 0.04), along > np.quantile(along, 0.96)
                else:
                    tendon = step(16, 5, path(np.flatnonzero(high)))
        else:
            bins = np.clip(((along + 1) * 12).astype(int), 0, 23)
            wide = np.zeros(24)
            # Past the wrist and ankle several tendons run side by side, which says nothing about how thick the muscle is.
            free = past_cuff(points, title) < 0.5 if re.search(LONG, title) and not re.search(SHORT, title) else np.ones(len(points), bool)
            for k in range(24):
                mine = points[(bins == k) & free]
                if len(mine) > 3:
                    wide[k] = np.sqrt(np.sort(np.linalg.eigvalsh(np.cov(mine.T)))[:2].sum())
            wide = np.convolve(np.pad(wide, 1, mode='edge'), [0.25, 0.5, 0.25], 'valid')
            if one.max() > 5 * wide.max() and not re.search(FACE, title):
                thin = np.interp((along + 1) * 12, np.arange(24) + 0.5, wide / wide.max())
                tendon = np.maximum(step(0.5, 0.3, thin), 0.9 * step(0.93, 1.0, np.abs(along)))
        flow = surface.solve(np.tile(np.eye(3), (len(faces), 1, 1)), np.zeros(len(points)), low | high, high.astype(float))
        way = surface.gradient(flow)
    if re.search(LONG, title) and not re.search(SHORT, title):
        tendon = np.maximum(tendon, past_cuff(points, title))
    if re.search(r'vastus|rectus femoris', title):
        # The four heads of the thigh share one tendon, which holds the kneecap.
        tendon = np.maximum(tendon, step(150, 112, points[:, 2] - points[:, 2].min()))
    if 'rectus abdominis' in title:
        height = (points[:, 2] - points[:, 2].min()) / np.ptp(points[:, 2])
        # The bands that divide it into the squares of a six-pack. Hers are where the model has them.
        if SEX == 'female':
            from flesh import groove
            away = groove(points)
        else:
            away = np.min([np.abs(height - h) for h in (0.6, 0.745, 0.89)], 0) * np.ptp(points[:, 2])
        tendon = np.maximum(step(0.12, 0.02, height), step(4.6, 2.2, away))
    way = way - np.einsum('ij,ij->i', way, surface.normal)[:, None] * surface.normal
    way /= np.maximum(1e-12, np.linalg.norm(way, axis=1))[:, None]
    line = way[:, :, None] * way[:, None, :]
    flat = np.eye(3) - surface.normal[:, :, None] * surface.normal[:, None, :]
    across = 0.01 * np.einsum('nij,njk->nik', flat - line, surface.gradient(points))
    right = surface.slope.T @ (across * surface.area[:, None, None]).reshape(-1, 3)
    label = surface.solve(line + 0.01 * np.eye(3), right)
    return label - label.mean(0) + points.mean(0), tendon


def fibers(points, faces, title, kind, belly):
    count, label = connected_components(sparse.coo_matrix((np.ones(2 * len(faces)), (np.r_[faces[:, 0], faces[:, 1]], np.r_[faces[:, 1], faces[:, 2]])), (len(points),) * 2), directed=False)
    place, tendon = points.astype(float).copy(), np.zeros(len(points))
    for k in range(count):
        ids = np.flatnonzero(label == k)
        if len(ids) > 11:
            mine = np.searchsorted(ids, faces[label[faces[:, 0]] == k])
            place[ids], tendon[ids] = piece(points[ids].astype(float), mine, title)
    tendon = np.maximum(tendon, white(points, title, belly))
    return np.concatenate([place, np.ones((len(points), 1)) if kind == 'tendons' else tendon[:, None]], 1)
