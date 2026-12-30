"""The resting shape of the penis: how long, thick and bent it is, and how far the foreskin covers the tip.

The model has it straight out and has no resting shape, so the numbers in resting.json make one. They are set in the editor, tools/penis-editor.html,
which repeats the sums of `rest` below. Run this file to give the editor the skin to show."""
import json
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import ConvexHull, cKDTree

ROOT = Path(__file__).resolve().parents[2]
CHOICES = Path(__file__).with_name('resting.json')
# The two shapes of the app, and the one that its body was built with.
PRESETS = Path(__file__).with_name('resting-presets.json')
BUILT = ROOT / '.cache/body/male/built.json'
# The rules for the shape, which the editor reads as well.
RULES = json.loads(Path(__file__).with_name('resting-rules.json').read_text())
# From the least to the most forward. The numbers are those in the names of the model's shapes.
FORESKIN = (2, 3, 4, 1, 5)
# The first bone starts this many cm behind the skin. The length counts from the skin.
INSIDE = 1.5
# How far the foreskin has come over the tip in each stage of `hood`.
STAGES = (0.25, 0.5, 0.75, 1)
# Finished cm for each mm of the model.
CM = 1656 / 1864.743 * 1727 / 1656 / 10

def chosen():
    """The shape that the body and the CT scan are built with: preset 1."""
    size = json.loads(PRESETS.read_text())['1']
    return size


def check(s, line):
    """Stops if the shape, from base to tip, does not hang down as far as resting-rules.json asks."""
    size, turn = np.linalg.norm(np.diff(line, axis=0), axis=1), np.radians(s['angles'])
    down = np.degrees(np.arctan2(size @ np.sin(turn), size @ np.cos(turn)))
    least = RULES['hangs']['atLeast']
    # Written so that a value that is not a number fails as well.
    if not down >= least - RULES['hangs']['buildAllowsLess']:
        raise SystemExit(f'The shape points {down:.0f} degrees below level. It has to be at least {least}. Bend it down and save again.')


# How the skin and hair look. This is the same for all sizes. These numbers are the model as it comes.
LOOK = dict(tone=0.273, painted=0, amount=1, long=1, high=20, wide=20, color='#1d140e')


def looks():
    return {**LOOK, **json.loads(CHOICES.read_text()).get('look', {})}


def curls(points, shift, middle, look):
    """The strands of pubic hair, 8 points each, and which of them stay. `shift` is how far the skin under each root has moved."""
    strands = points.reshape(-1, 8, 3).astype(float)
    root = strands[:, :2].mean(1)
    # Every strand has its own fixed number, so that a smaller amount leaves out the same ones each time.
    number = np.arange(len(strands)) * 0.6180339887498949 % 1
    # The edge of the hair is uneven by up to 6 mm each way.
    uneven = (number * 7 % 1 - 0.5) * 1.2
    stay = (number < look['amount']) & (np.linalg.norm(shift, axis=1) < 6) & (look['long'] > 0)
    stay &= ((root[:, 2] - middle) * CM + uneven < look['high']) & (np.abs(root[:, 0]) * 2 * CM + uneven < look['wide'])
    # A shorter strand keeps its thickness.
    center = (strands[:, ::2] + strands[:, 1::2]) / 2
    moved = root[:, None] + look['long'] * (center - root[:, None]) + shift[:, None]
    return (strands + np.repeat(moved - center, 2, axis=1)).reshape(-1, 3), stay


def shares(model):
    """How much each point follows each of the seven bones."""
    names, groups, count = model['bones'].tolist(), model['groups'].tolist(), len(model['body_points'])
    index, group, weight = model['weights'].T
    index, group = index.astype(int), group.astype(int)
    known = np.isin(group, [i for i, n in enumerate(groups) if n in names])
    total = np.maximum(np.bincount(index[known], weight[known], count), 1e-9)
    on = [group == groups.index(f'shaft{k}') for k in range(1, 8)]
    return np.stack([np.bincount(index[o], weight[o], count) for o in on], 1) / total[:, None]


def own_quads(model):
    return model['body_quads'][np.isin(model['body_material'], np.flatnonzero(np.char.startswith(model['body_materials'], 'Jason')))]


def straight(model):
    """The bones of the model from the first to the tip."""
    names = model['bones'].tolist()
    line = model['heads'][[names.index(f'shaft{k}') for k in range(1, 8)]].astype(float)
    own = np.unique(own_quads(model))
    return np.vstack([line, [0, model['body_points'][own, 1].min(), line[-1, 2]]])


def around(line, points, share):
    """How thick the model is around its shaft, in mm."""
    ends = np.linspace(line[2, 1], line[4, 1], 6)
    near = [points[(share.sum(1) > 0.9) & (points[:, 1] < a) & (points[:, 1] >= b)][:, [0, 2]] for a, b in zip(ends, ends[1:])]
    return float(np.median([ConvexHull(n).area for n in near if len(n) > 8]))


def hood(points, quads, share, farthest):
    """The foreskin sliding forward until it covers the tip: how far each point has moved in each stage, and how its share of the bones has changed.

    The model has it pulled back into a fold, and its own shapes move that fold by 2 cm at most, which is too little. Here the skin of the shaft slides
    forward as well, as real skin does. `farthest` is the model's strongest shape, which tells where the fold is."""
    count, held = len(points), share.sum(1) > 0.98
    a, b = np.concatenate([quads[:, [0, 1]], quads[:, [1, 2]], quads[:, [2, 3]], quads[:, [3, 0]]]).T
    graph = coo_matrix((np.linalg.norm(points[a] - points[b], axis=1) + 1e-6, (a, b)), (count, count)).tocsr()
    back, tip = -150.0, points[held, 1].min()
    begin = np.flatnonzero(held & (np.abs(points[:, 1] - back) < 5))
    # How far along the skin each point is, counted from the middle of the shaft.
    along = dijkstra(graph.maximum(graph.T), indices=begin, min_only=True)
    mine = np.flatnonzero(held & (points[:, 1] < back) & np.isfinite(along))
    middle = np.array([0, points[mine, 2].mean()])
    side = points[:, [0, 2]] - middle
    angle, radius = np.arctan2(side[:, 1], side[:, 0]), np.linalg.norm(side, axis=1)
    moved = -farthest[:, 1]
    turns = np.radians(np.arange(0, 360, 10))
    apart = lambda x, y: np.abs((x - y + np.pi) % (2 * np.pi) - np.pi)

    def smooth(v, times=2):
        for _ in range(times):
            v = (np.roll(v, 1, 0) + 2 * v + np.roll(v, -1, 0)) / 4
        return v

    def round_(table, at):
        """Reads a table with one row per direction, between its rows."""
        t = (at % (2 * np.pi)) / np.radians(10)
        i, f = t.astype(int) % 36, t - np.floor(t)
        f = f.reshape(-1, *[1] * (table.ndim - 1))
        return table[i] * (1 - f) + table[(i + 1) % 36] * f
    edge, root, edge_y, root_y = [], [], [], []
    levels = np.arange(back, tip - 1, -1.0)
    shell, core = np.zeros((36, len(levels))), np.zeros((36, len(levels)))
    for t in turns:
        near = mine[apart(angle[mine], t) < np.radians(14)]
        fold = near[moved[near] > 0.3]
        rim = fold[moved[fold] > 0.9 * moved[fold].max()]
        edge.append(along[rim].mean())
        edge_y.append(points[rim, 1].mean())
        root.append(along[fold].max())
        root_y.append(points[fold[along[fold].argmax()], 1])
    edge, root, edge_y, root_y = (smooth(np.array(v)) for v in (edge, root, edge_y, root_y))
    for k, t in enumerate(turns):
        near = mine[apart(angle[mine], t) < np.radians(12)]
        for table, some in ((shell, near), (core, near[along[near] > root[k]])):
            y = points[some, 1]
            table[k] = [max(radius[some][np.abs(y - l) < w].max(initial=0) for w in (2.5,)) for l in levels]
        # The tip counts from its groove forward. Behind that the shaft itself is what the skin lies on.
        gap = shell[k] == 0
        shell[k, gap] = np.interp(np.flatnonzero(gap), np.flatnonzero(~gap), shell[k, ~gap])
    shell, core = smooth(shell, 1), smooth(core, 1)

    def outer(at, y):
        """How far from the middle the covering skin lies, for each direction and place."""
        i = np.clip((back - y).astype(int), 0, len(levels) - 1)
        r = round_(shell, at)[np.arange(len(at)), i] + 2.4 * np.clip((round_(edge_y, at) + 6 - y) / 8, 0, 1)
        # It closes to a small opening in front of the tip.
        t = np.clip((tip + 5 - y) / 11, 0, 1)
        return r * (1 - t) + 5.5 * t
    order = mine[np.argsort(points[mine, 1])]
    reach = points[order, 1]
    steps = np.arange(tip, back + 1, 3.0)
    profile = np.stack([[share[order][np.abs(reach - y) < 5, k].mean() for y in steps] for k in range(7)], 1)
    at, s, old = angle[mine], along[mine], points[mine]
    s_edge, s_root, y_edge, y_root = (round_(v, at) for v in (edge, root, edge_y, root_y))
    u, v = np.clip(s / s_edge, 0, 1), np.clip((s - s_edge) / (s_root - s_edge), 0, 1)
    ease = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1))
    shifts, changes = [], []
    for c in STAGES:
        front = y_edge + c * (tip - 6 - y_edge)
        inside = s > s_edge
        y = np.where(inside, front + v * (y_root - front), back + u * (front - back))
        r = outer(at, y) - np.where(inside, 1.4, 0) * (1 - v ** 4)
        amount = np.where(inside, 1 - ease((v - 0.75) / 0.25), ease(u / 0.35)) * min(1, c * 4)
        amount[s >= s_root] = 0
        new = np.stack([r * np.cos(at), y, r * np.sin(at) + middle[1]], 1)
        shift, change = np.zeros((count, 3)), np.zeros((count, 7))
        shift[mine] = amount[:, None] * (new - old)
        now = old[:, 1] + shift[mine, 1]
        change[mine] = amount[:, None] * (np.stack([np.interp(now, steps, profile[:, k]) for k in range(7)], 1) - share[mine])
        shifts.append(shift)
        changes.append(change)
    return np.array(shifts), np.array(changes)


def stage(amount, tables):
    """A place between two stages of `hood`."""
    at = np.interp(amount, (0, *STAGES), range(len(STAGES) + 1))
    k = min(int(at), len(STAGES) - 1)
    return (tables[k - 1] * (1 - at + k) if k else 0) + tables[k] * (at - k)


def rest(points, line, share, girth, foreskin, hooded, s):
    """The points in their resting shape, and the places of the bones."""
    # The five shapes are blended. If they add up to more than one, they share it, because stacking them would stretch the skin too far.
    whole = max(1, sum(s['foreskin']))
    # They make way for the hood, which starts from the same fold.
    points = points + (1 - s['hood']) * sum(amount / whole * shape for amount, shape in zip(s['foreskin'], foreskin)) + stage(s['hood'], hooded[0])
    share = share + stage(s['hood'], hooded[1])
    size = np.linalg.norm(np.diff(line, axis=0), axis=1) * CM
    short, thin = (s['length'] * s['scale'] + INSIDE) / size.sum(), s['girth'] * s['scale'] / (girth * CM)
    new, out = [line[0]], points.copy()
    for k, angle in enumerate(np.radians(s['angles'])):
        wide = [(s['base'] + thin) / 2, thin, thin, thin, thin, thin * (1 + s['tip']) / 2, thin * s['tip']][k]
        spin = np.array([[1, 0, 0], [0, np.cos(angle), -np.sin(angle)], [0, np.sin(angle), np.cos(angle)]]) @ np.diag([wide, short, wide])
        out += share[:, k:k + 1] * ((points - line[k]) @ spin.T + new[k] - points)
        new.append(new[k] + spin @ (line[k + 1] - line[k]))
    return out, np.array(new)


def pictures(model, out):
    """The pictures of the skin for the editor."""
    from PIL import Image

    from jason import as_relief, baked, corners_of, is_, look_up, read, relief, warmer
    out.mkdir(exist_ok=True)
    save = lambda name, image: Image.fromarray(np.clip(image, 0, 255).astype(np.uint8)).save(out / f'{name}.webp', quality=90)
    colors = {part: warmer(read(f'DefaultMale_{part}_D01.jpg', 2048)) for part in ('Torso', 'Legs')}
    slopes = {part: relief(f'{part}N.jpg', size=2048) for part in colors}
    # White where a hair is painted.
    hairs = {part: read(f'JPBH81-{name}.jpg', 2048) for part, name in (('Torso', 'TorsoNG-L07a'), ('Legs', 'LegsNG'))}
    for part in colors:
        save(f'{part.lower()}-color', colors[part])
        save(f'{part.lower()}-relief', as_relief(slopes[part]))
        save(f'{part.lower()}-hair', hairs[part])
    _, places = corners_of(model, 'body', is_(model, 'Jason'))
    there = baked(model['body_uv Dicktator UVs v2'][places] % 1, model['body_uv'][places] % 1, 2048)
    share = read('Dicktator_DK_TM.jpg', 2048, 'L')[..., None] / 255
    around_ = look_up(colors['Torso'], there) * (1 - share)
    save('groin-light', around_ + share * warmer(read('DicktatorWhiteTextureWarp.png', 2048)))
    save('groin-dark', around_ + share * warmer(read('Dicktator_DK_S1_DifM01a.jpg', 2048)))
    save('groin-relief', as_relief(relief('PenisNormal.jpg', size=2048) * share + look_up(slopes['Torso'], there) * (1 - share)))
    save('groin-hair', look_up(hairs['Torso'], there) * (1 - share))


if __name__ == '__main__':
    model = np.load(ROOT / '.cache/Jason/jason.npz')
    points, line, share = model['body_points'].astype(float), straight(model), shares(model)
    skin = np.isin(model['body_material'], [i for i, n in enumerate(model['body_materials'].tolist()) if n.startswith(('Jason', 'Torso', 'Legs'))])
    near = (np.abs(points[:, 0]) < 230) & (points[:, 2] > line[0, 2] - 230) & (points[:, 2] < line[0, 2] + 190)
    quads = model['body_quads'][skin]
    quads = quads[near[quads].all(1)]
    used, quads = np.unique(quads, return_inverse=True)
    quads = quads.reshape(-1, 4)
    slid, changed = hood(points, own_quads(model), share, model[f'foreskin_{FORESKIN[-1]}'])
    out = ROOT / '.cache/editor'
    out.mkdir(exist_ok=True)
    pictures(model, out / 'textures')
    # A point lies at several places in the pictures where two parts of the skin meet, so each such place gets a point of its own.
    kinds, parts = model['body_materials'].tolist(), {}
    for part, starts in (('groin', 'Jason'), ('torso', 'Torso'), ('legs', 'Legs')):
        mine = np.isin(model['body_material'], [i for i, n in enumerate(kinds) if n.startswith(starts)]) & near[model['body_quads']].all(1)
        uv = model['body_uv Dicktator UVs v2' if part == 'groin' else 'body_uv'][model['body_maps'][mine]].reshape(-1, 2)
        both, back = np.unique(np.concatenate([np.searchsorted(used, model['body_quads'][mine]).reshape(-1, 1), uv.round(5)], 1), axis=0, return_inverse=True)
        back = back.reshape(-1, 4)
        parts[part] = dict(source=both[:, 0].astype(int).tolist(), uv=both[:, 1:].round(5).ravel().tolist(), triangles=np.concatenate([back[:, :3], back[:, [0, 2, 3]]]).ravel().tolist())
    strands = model['curls_points']
    far, root = cKDTree(points[used]).query(strands.reshape(-1, 8, 3)[:, :2].mean(1))
    strands, root = strands.reshape(-1, 8, 3)[far < 10], root[far < 10]
    print(len(far) - len(root), 'strands lie outside the picture')
    out = out / 'resting-skin.json'
    out.write_text(json.dumps(dict(
        cm=CM, inside=INSIDE, girth=around(line, points, share), line=line.round(3).tolist(), points=points[used].round(2).ravel().tolist(), share=share[used].round(4).ravel().tolist(),
        triangles=np.concatenate([quads[:, :3], quads[:, [0, 2, 3]]]).ravel().tolist(), foreskin=[model[f'foreskin_{n}'][used].round(2).ravel().tolist() for n in FORESKIN],
        parts=parts, curls=strands.round(2).ravel().tolist(), roots=root.tolist(), look=LOOK,
        stages=STAGES, hood=slid[:, used].round(2).reshape(len(STAGES), -1).tolist(), hoodShare=changed[:, used].round(4).reshape(len(STAGES), -1).tolist())))
    print(out, out.stat().st_size // 1024, 'KB')
