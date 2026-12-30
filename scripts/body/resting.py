"""The resting shape of the penis: how long, thick and bent it is, and how far the foreskin covers the tip.

The model has it straight out and has no resting shape, so the numbers in resting.json make one. They are set in the editor, tools/resting.html,
which repeats the sums of `rest` below. Run this file to give the editor the skin to show."""
import json
from pathlib import Path

import numpy as np
from scipy.spatial import ConvexHull

ROOT = Path(__file__).resolve().parents[2]
CHOICES = Path(__file__).with_name('resting.json')
# From the least to the most forward. The numbers are those in the names of the model's shapes.
FORESKIN = (2, 3, 4, 1, 5)
# Finished cm for each mm of the model.
# The first bone starts this many cm behind the skin. The length counts from the skin.
INSIDE = 1.5
CM = 1656 / 1864.743 * 1727 / 1656 / 10


def chosen():
    choices = json.loads(CHOICES.read_text())
    return choices['sizes'][choices['use']]


def shares(model):
    """How much each point follows each of the seven bones."""
    names, groups, count = model['bones'].tolist(), model['groups'].tolist(), len(model['body_points'])
    index, group, weight = model['weights'].T
    index, group = index.astype(int), group.astype(int)
    known = np.isin(group, [i for i, n in enumerate(groups) if n in names])
    total = np.maximum(np.bincount(index[known], weight[known], count), 1e-9)
    on = [group == groups.index(f'shaft{k}') for k in range(1, 8)]
    return np.stack([np.bincount(index[o], weight[o], count) for o in on], 1) / total[:, None]


def straight(model):
    """The bones of the model from the first to the tip."""
    names = model['bones'].tolist()
    line = model['heads'][[names.index(f'shaft{k}') for k in range(1, 8)]].astype(float)
    own = np.unique(model['body_quads'][np.isin(model['body_material'], np.flatnonzero(np.char.startswith(model['body_materials'], 'Jason')))])
    return np.vstack([line, [0, model['body_points'][own, 1].min(), line[-1, 2]]])


def around(line, points, share):
    """How thick the model is around its shaft, in mm."""
    ends = np.linspace(line[2, 1], line[4, 1], 6)
    near = [points[(share.sum(1) > 0.9) & (points[:, 1] < a) & (points[:, 1] >= b)][:, [0, 2]] for a, b in zip(ends, ends[1:])]
    return float(np.median([ConvexHull(n).area for n in near if len(n) > 8]))


def rest(points, line, share, girth, foreskin, s):
    """The points in their resting shape, and the places of the bones."""
    if s['foreskin']:
        points = points + s['cover'] * foreskin[s['foreskin'] - 1]
    size = np.linalg.norm(np.diff(line, axis=0), axis=1) * CM
    short, thin = (s['length'] + INSIDE) / size.sum(), s['girth'] / (girth * CM)
    new, out = [line[0]], points.copy()
    for k, angle in enumerate(np.radians(s['angles'])):
        wide = [(s['base'] + thin) / 2, thin, thin, thin, thin, thin * (1 + s['tip']) / 2, thin * s['tip']][k]
        spin = np.array([[1, 0, 0], [0, np.cos(angle), -np.sin(angle)], [0, np.sin(angle), np.cos(angle)]]) @ np.diag([wide, short, wide])
        out += share[:, k:k + 1] * ((points - line[k]) @ spin.T + new[k] - points)
        new.append(new[k] + spin @ (line[k + 1] - line[k]))
    return out, np.array(new)


if __name__ == '__main__':
    model = np.load(ROOT / '.cache/Jason/jason.npz')
    points, line, share = model['body_points'].astype(float), straight(model), shares(model)
    skin = np.isin(model['body_material'], [i for i, n in enumerate(model['body_materials'].tolist()) if n.startswith(('Jason', 'Torso', 'Legs'))])
    near = (np.abs(points[:, 0]) < 230) & (points[:, 2] > line[0, 2] - 230) & (points[:, 2] < line[0, 2] + 190)
    quads = model['body_quads'][skin]
    quads = quads[near[quads].all(1)]
    used, quads = np.unique(quads, return_inverse=True)
    quads = quads.reshape(-1, 4)
    out = ROOT / '.cache/editor'
    out.mkdir(exist_ok=True)
    out = out / 'resting-skin.json'
    out.write_text(json.dumps(dict(
        cm=CM, inside=INSIDE, girth=around(line, points, share), line=line.round(3).tolist(), points=points[used].round(2).ravel().tolist(), share=share[used].round(4).ravel().tolist(),
        triangles=np.concatenate([quads[:, :3], quads[:, [0, 2, 3]]]).ravel().tolist(), foreskin=[model[f'foreskin_{n}'][used].round(2).ravel().tolist() for n in FORESKIN])))
    print(out, out.stat().st_size // 1024, 'KB')
