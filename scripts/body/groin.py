"""Closes the front of her groin. The lower edge of the belly wall ends on the ligament between the hip bone and the pubic bone, and the
muscles that bend the hip fill the space right behind it. All of this follows her skin there."""
import re
from functools import lru_cache

import numpy as np
from scipy import ndimage as ndi

import truth
from female import smooth

SHEETS = ('external oblique', 'internal oblique', 'transversus abdominis')
CORE = ('rectus abdominis', 'pyramidalis', 'linea alba')
DEEP = r'iliacus|psoas|pectineus'
COVER = r'sartorius|tensor fasciae|rectus femoris'
LOW, HIGH, CELL = np.array([0.0, 740.0]), np.array([140.0, 990.0]), 2.0
SHAPE = tuple(((HIGH - LOW) / CELL).astype(int))
OVER = 8.0  # mm from the skin to the ligament
THICK = 35.0


def cell(points):
    return np.clip(((np.stack([np.abs(points[:, 0]), points[:, 2]], 1) - LOW) / CELL).astype(int), 0, np.array(SHAPE) - 1)


def read(grid, points):
    return ndi.map_coordinates(grid, ((np.stack([np.abs(points[:, 0]), points[:, 2]], 1) - LOW) / CELL - 0.5).T, order=1, mode='nearest')


def near(grid):
    """Fills the empty cells from the nearest full one."""
    return grid[tuple(ndi.distance_transform_edt(~np.isfinite(grid), return_distances=False, return_indices=True))]


@lru_cache
def skin(side):
    mask, low = truth.part([-140, -270, 740], [140, -60, 990])
    front = np.where(mask.any(1), mask.argmax(1), mask.shape[1]) + low[1] + 0.0
    front = front[140:] if side > 0 else front[:140][::-1]
    return ndi.gaussian_filter(front.reshape(70, 2, -1).mean(1), 1.5)


def sampled(name):
    """Many points all over one muscle, as it lies before this step."""
    import flesh
    import hips
    from parts import named, raw
    corners = raw(named(name)[0]).reshape(-1, 3).astype(float)
    points, index = np.unique(corners, axis=0, return_inverse=True)
    points = flesh.base_fit(points)
    if re.search(hips.MUSCLES, name):
        points = hips.fill(points, name)
    if name.endswith(SHEETS):
        points = flesh.forward(points)
        if name.endswith('external oblique'):
            points = flesh.over_ribs(points)
    if name.endswith(CORE):
        points = flesh.forward(points)
        if name.endswith('rectus abdominis'):
            points = flesh.shape_abs(points)
        elif name == 'linea alba':
            points = flesh.shape_middle(points)
    t = points[index.ravel()].reshape(-1, 3, 3)
    n = 7
    share = np.array([(i, j, n - i - j) for i in range(n + 1) for j in range(n + 1 - i)]) / n
    out = np.einsum('ka,nab->nkb', share, t).reshape(-1, 3)
    return out[(np.abs(out[:, 0]) < HIGH[0]) & (out[:, 2] > LOW[1]) & (out[:, 2] < HIGH[1])]


def height(points, sign=1):
    """The front of some muscles seen from the front (or the back, with -1). Empty cells are infinite."""
    grid = np.full(SHAPE, np.inf)
    np.minimum.at(grid, tuple(cell(points).T), sign * points[:, 1])
    return sign * grid


def pushed(points, deep, move):
    import flesh
    hold = smooth(0, 12, flesh.clearance(flesh.saved()[1], points))
    return read(move, points) * np.clip(1 - (points[:, 1] - read(deep, points)) / THICK, 0, 1) * hold


@lru_cache
def low_belly():
    """How far the wall just above the pubic bone has to come forward, the same for all of its layers. It ends on the bone, so there it stays deeper."""
    front = np.full(SHAPE, np.inf)
    for name in ('left rectus abdominis', 'right rectus abdominis', 'left pyramidalis', 'right pyramidalis', 'linea alba'):
        front = np.minimum(front, height(sampled(name)))
    front = ndi.gaussian_filter(near(front), 1.5)
    rows = LOW[1] + CELL * (np.arange(SHAPE[1]) + 0.5)
    out = LOW[0] + CELL * (np.arange(SHAPE[0]) + 0.5)
    deep = np.interp(rows, [822, 834, 846, 862, 890], [17.0, 13.0, 9.0, 6.5, 5.0])
    goal = (skin(1) + skin(-1)) / 2 + deep
    move = np.clip(goal - front, -24, 0) * smooth(818, 828, rows) * smooth(905, 888, rows)
    return ndi.gaussian_filter(move, (2, 1.5)) * smooth(62, 40, out)[:, None], front, goal


@lru_cache
def plan(side):
    word = 'left' if side > 0 else 'right'
    band = sampled(f'{word} inguinal ligament')
    x = np.abs(band[:, 0])
    out = np.arange(LOW[0] + 1, HIGH[0], CELL)
    have = np.array([(np.abs(x - v) < 3).any() for v in out])
    middle = np.array([band[np.abs(x - v) < 3].mean(0)[1:] if h else [np.nan] * 2 for v, h in zip(out, have)])
    y, z = (ndi.gaussian_filter1d(np.interp(out, out[have], middle[have, k]), 2, mode='nearest') for k in (0, 1))
    ends = smooth(x.min() + 2, x.min() + 18, out) * smooth(x.max() - 1, x.max() - 14, out)
    rows = LOW[1] + CELL * (np.arange(SHAPE[1]) + 0.5)
    on_line = np.stack([out, 0 * out, z], 1)
    goal = y + ends * (read(skin(side), on_line) + OVER - y)
    above = rows[None] - z[:, None]

    # The sheets of the belly wall come down onto the ligament.
    middle = low_belly()[2]
    sheet = near(height(sampled(f'{word} external oblique')))
    wall = (goal[:, None] - 2.0 - ndi.gaussian_filter(sheet, 2)) * smooth(38, 2, above) * smooth(16, 30, out)[:, None] * smooth(124, 108, out)[:, None]
    # Beside the lower abs the sheets lie level with them.
    level = np.clip(middle - ndi.gaussian_filter(sheet, 1.5), -24, 4) * smooth(818, 828, rows) * smooth(905, 888, rows)
    beside = smooth(56, 40, out)[:, None] * smooth(828, 838, rows) * smooth(900, 885, rows)
    wall = wall * (1 - beside) + level * beside

    # The muscles behind it come forward, up to the ligament or to the back of the muscles that lie over them.
    inner = [sampled(f'{word} {n}') for n in ('iliacus', 'psoas major', 'pectineus')]
    deep = height(np.concatenate(inner))
    there = ndi.gaussian_filter(np.isfinite(deep).astype(float), 2)
    deep = ndi.gaussian_filter(near(deep), 2)
    # The straps over the front of the hip rise up to her skin first, so that no notch is left below the hip bone.
    straps = [sampled(f'{word} {n}') for n in ('sartorius', 'tensor fasciae latae', 'rectus femoris')]
    strap = height(np.concatenate(straps))
    lies = ndi.gaussian_filter(np.isfinite(strap).astype(float), 2)
    strap = ndi.gaussian_filter(near(strap), 2)
    lift = ndi.gaussian_filter(np.clip(skin(side) + 7.0 - strap, -16, 0) * smooth(0.2, 0.6, lies), 2)
    lift = lift * smooth(790, 830, rows) * smooth(935, 915, rows) * smooth(80, 92, out)[:, None] * smooth(139, 122, out)[:, None]
    back = height(np.concatenate([m + np.stack([0 * m[:, 0], pushed(m, strap, lift), 0 * m[:, 0]], 1) for m in straps]), -1)
    want = skin(side) + 9.0
    want = np.maximum(want, np.where(np.isfinite(back), back + 1.0, -np.inf))
    want = np.maximum(want, np.where(above > -10, (goal + 4.0)[:, None] + 0.25 * np.maximum(0, above), -np.inf))
    move = np.clip(ndi.gaussian_filter(want, 1.5) - deep, -32, 0) * smooth(0.2, 0.6, there)
    move = ndi.gaussian_filter(move, 1.5) * smooth(765, 800, rows) * smooth(45, 15, above) * smooth(14, 26, out)[:, None]
    # Evening it out leaves some of them short, so what is missing is added once more.
    moved = [m + np.stack([0 * m[:, 0], pushed(m, deep, move), 0 * m[:, 0]], 1) for m in inner]
    after = ndi.gaussian_filter(near(height(np.concatenate(moved))), 1.5)
    rest = np.clip(ndi.gaussian_filter(want, 1.0) - after, -16, 0) * smooth(0.2, 0.6, there)
    move = move + ndi.gaussian_filter(rest, 1.0) * smooth(765, 800, rows) * smooth(45, 15, above) * smooth(14, 26, out)[:, None]
    return dict(line=z, band=goal - y, wall=wall, deep=deep, move=move, strap=strap, lift=lift, front=ndi.gaussian_filter(sheet, 1) + wall, above=np.broadcast_to(above, SHAPE))


def close(points, name=''):
    import hips
    out = points.copy()
    for side in (1, -1):
        ids = np.flatnonzero((points[:, 0] * side > 0) & (np.abs(points[:, 0]) < HIGH[0]) & (points[:, 2] > LOW[1]) & (points[:, 2] < HIGH[1]) & (points[:, 1] < -60))
        if not len(ids):
            continue
        p = points[ids]
        made = plan(side)
        if name.endswith('inguinal ligament'):
            out[ids, 1] += np.interp(np.abs(p[:, 0]), np.arange(LOW[0] + 1, HIGH[0], CELL), made['band'])
        elif name.endswith(SHEETS):
            out[ids, 1] += read(made['wall'], p)
            x, z = np.abs(p[:, 0]), p[:, 2]
            # Just above the pubic bone they reach in to the edge of the abs, and at the hip bone the inner sheets stay behind the outer one.
            out[ids, 0] -= side * 13 * smooth(54, 36, x) * smooth(16, 26, x) * smooth(826, 836, z) * smooth(888, 866, z)
            # Their lower corner runs down to the ligament and the bone, along her skin.
            q = out[ids]
            x = np.abs(q[:, 0])
            short = np.clip(850 - np.interp(x, np.arange(LOW[0] + 1, HIGH[0], CELL), made['line']), 0, 24) * smooth(50, 40, x) * smooth(884, 850, z) * smooth(822, 834, z)
            short = np.minimum(short, np.maximum(0, q[:, 2] - 827))
            low = q - np.stack([0 * z, 0 * z, short], 1)
            out[ids, 1] += read(low_belly()[2], low) - read(low_belly()[2], q)
            out[ids, 2] = low[:, 2]
            x = np.abs(p[:, 0])
            inner = 0.0 if 'external' in name else 2.5 if 'internal' in name else 4.5
            out[ids, 1] += inner * smooth(88, 100, x) * smooth(870, 890, z) * smooth(955, 930, z)
        elif name.endswith(CORE):
            if name != 'linea alba':
                # Their inner edges meet the band in the middle.
                x, z = np.abs(p[:, 0]), p[:, 2]
                out[ids, 0] -= side * np.minimum(3.6, 0.8 * x) * smooth(26, 7, x) * smooth(985, 945, z)
            out[ids, 1] += read(low_belly()[0], p) + (name == 'linea alba') * 2.5 * smooth(896, 878, p[:, 2])
        elif re.search(COVER, name):
            out[ids, 1] += pushed(p, made['strap'], made['lift'])
        else:
            y = p[:, 1] + pushed(p, made['deep'], made['move'])
            if not name:
                # Vessels run behind the belly wall.
                move, front, _ = low_belly()
                wall = np.maximum(read(made['front'], p), np.where(np.abs(p[:, 0]) < 62, read(front + move, p), -np.inf))
                y = np.where(read(made['above'], p) > -4, np.maximum(y, np.minimum(wall + 9.0, p[:, 1] + 25)), y)
            out[ids, 1] = y
            if 'pectineus' in name:
                # Its upper edge reaches up behind the ligament.
                out[ids, 2] += 11 * smooth(818, 842, p[:, 2])
    much = smooth(LOW[1], LOW[1] + 40, points[:, 2]) * smooth(HIGH[1], HIGH[1] - 40, points[:, 2]) * (np.abs(points[:, 0]) < 135) * (points[:, 1] < -60)
    return truth.ease(out, hips.skin(), 2.0, 5.0, much)


def touches(name):
    return name.endswith((*SHEETS, *CORE, 'inguinal ligament')) or bool(re.search(DEEP + '|' + COVER, name))


def prepare():
    low_belly(), plan(1), plan(-1)
