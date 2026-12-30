"""Opens the model's canal a little, and fits the lower end of the man's bowel to it.

The model's canal starts at the opening, runs up and forward, and widens into a pocket that turns back again. The rectum is bent around that line,
and the ring muscle lies flat under the skin around it. The organs in front of it move forward to make room, and the muscles of the pelvic floor go around it."""
from functools import lru_cache

import numpy as np
from scipy.interpolate import PchipInterpolator

from brawn import smooth
from parts import SEX

OPEN = 2.5  # radius of the opening in mm. The model has it pressed shut, which leaves nothing to fit the muscle to.
RIM = np.array([-0.5, -78.5, 800.5])  # its middle, level with the skin
INNER = np.array([-2.0, -91.8, 809.4])  # where the canal widens into the pocket
SLOPE = np.radians(25)  # the skin around it rises toward the back
INWARD, BACK = np.array([0, -np.sin(SLOPE), np.cos(SLOPE)]), np.array([0, np.cos(SLOPE), np.sin(SLOPE)])

# Along the middle of the canal, from the opening up: depth and height, then half the width from side to side and from front to back.
# From the third place on, the pocket lies inside with 3 mm to spare for the wall. The last place is where the rectum is as it was.
LINE = np.array([[-78.5, 800.5, 4.5, 4.5], [-85, 804.8, 5, 5], [-94, 812, 12, 11], [-95.5, 820, 18, 17], [-90.5, 829, 18, 18.5], [-83, 838, 16.5, 17.5], [-76, 848, 15.5, 15], [-73, 866, 17, 15]])
ACROSS = -1.0  # the pocket lies a little to his right
RING_DEEP = 6.0  # how far the middle of the ring muscle lies under the skin, in mm
if SEX == 'female':
    # The model of the woman has the same: a narrow canal behind the opening, and a closed pocket above it.
    RIM, INNER, ACROSS = np.array([0.0, -81.5, 790.0]), np.array([0.0, -86.0, 797.0]), 0.0
    SLOPE = np.radians(28)
    INWARD, BACK = np.array([0, -np.sin(SLOPE), np.cos(SLOPE)]), np.array([0, np.cos(SLOPE), np.sin(SLOPE)])
    LINE = np.array([[-81.5, 790, 4.5, 4.5], [-86.5, 796, 8, 10], [-88, 803, 10.8, 12], [-84.5, 810, 12.6, 13], [-80, 818, 13.3, 14], [-77, 830, 13.5, 13.7], [-76.6, 840, 13, 13], [-70, 852, 15.5, 12], [-66.5, 868, 17, 12]])
# Her vagina in the same terms, with its wall. The muscles of the pelvic floor pass on both sides of it.
FRONT = np.array([[-109.5, 784, 5, 9], [-107.5, 800, 5, 6.5], [-103.5, 812, 6.5, 7.5], [-102, 821, 8.5, 8.5], [-104, 830, 14, 12], [-100, 840, 19, 11]])
FLOOR = ('puborectalis', 'pubococcygeus', 'iliococcygeus')
FORWARD = 17.0
THICKER = 1.5


def loops(quads, points):
    """The closed rows of points that run around the canal, from the pocket out to the skin."""
    middle = points[quads].mean(1)
    quads = quads[(np.abs(middle - (RIM + INNER) / 2) < [14, 30, 34]).all(1)]
    at = {}
    for i, f in enumerate(quads):
        for k in range(4):
            at.setdefault(frozenset((f[k], f[(k + 1) % 4])), []).append((i, k))
    found = {}
    for i in range(len(quads)):
        for k in (0, 1):
            j, s, sides = i, k, ([], [])
            for _ in range(200):
                f = quads[j]
                sides[0].append(f[s])
                sides[1].append(f[(s + 1) % 4])
                further = [n for n in at[frozenset((f[(s + 2) % 4], f[(s + 3) % 4]))] if n[0] != j]
                if not further:
                    break
                j, s = further[0]
                if j == i:
                    for side in sides if s == k else ():
                        found[frozenset(side)] = side
                    break
    way = (RIM - INNER) / np.linalg.norm(RIM - INNER)
    narrow = [np.array(v) for v in found.values() if len(v) == 49 and len(set(v)) == 49]
    return sorted(narrow, key=lambda v: (points[v].mean(0) - INNER) @ way)


def opened(quads, points):
    """Moves the walls of the canal apart, to a round opening. The skin around it and the pocket behind it follow a little."""
    from scipy.sparse import coo_matrix, diags
    from scipy.sparse.linalg import spsolve
    rows = loops(quads, points)
    pairs = np.concatenate([quads[:, [k, (k + 1) % 4]] for k in range(4)])
    pairs = pairs[pairs[:, 0] != pairs[:, 1]]
    links = coo_matrix((np.ones(2 * len(pairs)), np.concatenate([pairs, pairs[:, ::-1]]).T), (len(points),) * 2).tocsr()
    links.data[:] = 1
    # Every point gets its direction from the row further in, so that folds in the slit cannot swap two of them.
    canal = (INNER - RIM) / np.linalg.norm(INNER - RIM)
    turn, out, held = {}, points.copy(), np.zeros(len(points), bool)
    for n, row in enumerate(rows):
        share = n / max(1, len(rows) - 1)
        inward = canal * (1 - share) + INWARD * share
        inward /= np.linalg.norm(inward)
        back = np.cross(inward, [1.0, 0, 0])
        if n == 0:
            off = points[row] - points[row].mean(0)
            x, y = off[:, 0], off @ back
            sign = np.sign((x * np.roll(y, -1) - y * np.roll(x, -1)).sum())
            even = sign * np.arange(len(row)) * 2 * np.pi / len(row)
            start = np.angle(np.exp(1j * (np.arctan2(y, x) - even)).sum())
            turn.update(zip(row, start + even))
        else:
            before = rows[n - 1]
            for v in row:
                near = np.intersect1d(links[v].indices, before)
                if len(near) and v not in turn:
                    turn[v] = np.angle(np.exp(1j * np.array([turn[u] for u in near])).sum())
        angle = np.array([turn[v] for v in row])
        out[row] = INNER * (1 - share) + RIM * share + OPEN * (np.cos(angle)[:, None] * [1, 0, 0] + np.sin(angle)[:, None] * back)
        held[row] = True
    # The rest follows, up to 25 mm away.
    middle = (RIM + INNER) / 2
    used = np.zeros(len(points), bool)
    used[pairs] = True
    free = np.flatnonzero(used & ~held & (np.linalg.norm(points - middle, axis=1) < 25))
    move = out - points
    pull = links[free]
    move[free] = spsolve((diags(np.asarray(pull.sum(1)).ravel()) - pull[:, free]).tocsc(), pull @ np.where(held[:, None], move, 0))
    return points + move


@lru_cache
def line(front=False):
    """The line in steps of 0.5 mm: places, directions and half widths."""
    stops = FRONT if front else LINE
    along = np.append(0, np.cumsum(np.hypot(*np.diff(stops[:, :2], axis=0).T)))
    s = np.arange(0, along[-1], 0.5)
    values = PchipInterpolator(along, stops)(s)
    way = np.gradient(values[:, :2], axis=0)
    return s, values[:, :2], way / np.linalg.norm(way, axis=1)[:, None], values[:, 2:]


@lru_cache
def source(high=None):
    """The middle and half widths of the source's rectum at each height, from its lower end to where it is left as it was."""
    from parts import named, raw
    from place import warp
    points = raw(named('rectum')[0]).reshape(-1, 3).astype(float)
    low = points[:, 2].min()
    z = np.arange(low, low + 120, 2.0)
    if high is None:
        now = warp('trunk')(np.stack([0 * z, np.full(len(z), -55.0), z], 1))[:, 2]
        high = np.interp(LINE[-1, 1], now, z)
    z = np.arange(low + 4, high + 14, 4.0)
    slices = [points[np.abs(points[:, 2] - h) < 4] for h in z]
    middle = np.array([(p.min(0) + p.max(0))[:2] / 2 for p in slices])
    half = np.array([np.ptp(p, 0)[:2] / 2 for p in slices])
    return low, high, z, middle, half


def bent(points, at, high=None):
    """Puts points of the source around the line, `at` mm from the opening."""
    s, path, way, wide = line()
    _, _, z, middle, half = source(high)
    pick = lambda values: np.stack([np.interp(at, s, values[:, k]) for k in (0, 1)], 1)
    here = lambda values: np.stack([np.interp(points[:, 2], z, values[:, k]) for k in (0, 1)], 1)
    off = (points[:, :2] - here(middle)) / here(half) * pick(wide)
    (y, up), way = pick(path).T, pick(way)
    way /= np.linalg.norm(way, axis=1)[:, None]
    # Backward and across the line. Beyond either end the points go straight on.
    past = np.minimum(at, 0) + np.maximum(at - s[-1], 0)
    return np.stack([ACROSS + off[:, 0], y + off[:, 1] * way[:, 1] + past * way[:, 0], up - off[:, 1] * way[:, 0] + past * way[:, 1]], 1)


def rectum(points, placed):
    """`placed` is where the rectum would go without this. The two pass into each other at the upper end of the line."""
    from scipy.ndimage import gaussian_filter1d
    own = None
    if SEX == 'female':
        # The height in the source that comes to lie at the upper end of the line.
        own = float(np.median(points[np.abs(placed[:, 2] - LINE[-1, 1]) < 3, 2]))
    low, high, z, middle, _ = source(own)
    long = line()[0][-1]
    # The source's rectum is cut off at a slant. Each side of it is drawn down to the opening on its own.
    off = points[:, :2] - np.stack([np.interp(points[:, 2], z, middle[:, k]) for k in (0, 1)], 1)
    side = (np.arctan2(off[:, 1], off[:, 0]) / (2 * np.pi) % 1) * 24
    wall = np.hypot(*off.T) > 6
    ends = np.array([points[wall & (side.astype(int) == k), 2].min() for k in range(24)])
    ends = np.minimum(gaussian_filter1d(ends, 1, mode='wrap'), high - 30)
    low = np.interp(side, np.arange(-1, 25) + 0.5, np.concatenate([ends[-1:], ends, ends[:1]]))
    keep = smooth(high - 16, high, points[:, 2])[:, None]
    return keep * placed + (1 - keep) * bent(points, np.maximum(points[:, 2] - low, 0) / (high - low) * long, own)


def ring(points):
    """Lays the ring muscle flat under the skin, around the canal. The source has only thin strands of it, so they also get thicker on every side."""
    from mesh import normals_of
    middle = (points.min(0) + points.max(0)) / 2
    flat = np.linalg.eigh(np.cov((points - middle).T))[1][:, 0]
    flat = flat * np.sign(flat[2])
    behind = np.cross(flat, [1.0, 0, 0])
    way = INNER - RIM
    goal = RIM + way * RING_DEEP / (way @ INWARD)
    off = points - middle
    out = goal + off[:, :1] * [1, 0, 0] + (off @ behind)[:, None] * BACK + (off @ flat)[:, None] * INWARD
    _, first, index = np.unique(np.round(points, 3), axis=0, return_index=True, return_inverse=True)
    faces, spots = index.reshape(-1, 3), out[first]
    normals = normals_of(spots, np.concatenate([faces, faces[:, 2:]], 1))
    a, b, c = (spots[faces[:, k]] for k in range(3))
    if np.einsum('ij,ij->i', a, np.cross(b, c)).sum() < 0:
        normals = -normals
    return (spots + THICKER * normals)[index.ravel()]


def around(points, wall=1.06, reach=1.9, front=False):
    """Moves what would lie in the bowel out to its wall. What is further off moves less, so nothing changes its order."""
    from scipy.spatial import cKDTree
    s, path, way, wide = line(front)
    far, near = cKDTree(path).query(points[:, 1:])
    off = points[:, 1:] - path[near]
    back = off[:, 0] * way[near, 1] - off[:, 1] * way[near, 0]
    x = points[:, 0] - ACROSS
    r = np.maximum(np.hypot(x / wide[near, 0], back / wide[near, 1]), 0.05)
    grow = np.where(r < reach, (wall + r * (reach - wall) / reach) / r, 1)
    # Not below the opening, and less and less above the upper end.
    much = smooth(4, 14, s[near]) * smooth(s[-1], s[-1] - 14, s[near])
    grow = (1 + (np.minimum(grow, 8) - 1) * much)[:, None]
    middle = np.concatenate([np.full((len(points), 1), ACROSS), path[near]], 1)
    return middle + (points - middle) * grow


def forward(points, still=-178, whole=-132):
    """The room in front of the bowel. It fades out before the pubic bone, above the bladder's floor, and to the sides."""
    x, y, z = np.abs(points[:, 0] - ACROSS), points[:, 1], points[:, 2]
    much = smooth(still, whole, y) * smooth(52, 28, x) * smooth(888, 838, z) * smooth(788, 802, z)
    return points - np.stack([0 * x, FORWARD * much, 0 * x], 1)


def arrange(name, kind, source_points, placed):
    """The last step for everything near the opening."""
    if kind == 'rectum':
        return rectum(source_points, placed)
    if name == 'external anal sphincter':
        from place import tuck
        return tuck(ring(source_points), 2.0, 5.0)
    if name.endswith(FLOOR):
        return around(placed)
    if kind == 'bladder':
        return around(forward(placed, -168, -120))
    if kind in ('prostate', 'ureters') or kind == 'reproductive' and 'penis' not in name:
        return around(forward(placed))
    return placed
