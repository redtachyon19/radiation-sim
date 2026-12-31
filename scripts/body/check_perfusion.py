"""Run SEX=female python check_perfusion.py [vessels.bin] after a full-body export."""
import gzip
import json
import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from export import CENTER, OUT, SIZE
from perfusion import sample, skin_depth, territories
from ways import CELL, LOW, coarse, ground, solids


def tubes(tri):
    """Recover the rings and centres of each six-sided sweep in face order."""
    start = 0
    # Every tube ends in two fans. The first fan has one common first
    # vertex, the second a common last vertex. No side face has this form.
    groups = tri.reshape(-1, 6, 3, 3)
    caps = np.where((groups[:, :, 0] == groups[:, :1, 0]).all(axis=(1, 2)))[0]
    for cap in caps:
        assert (groups[cap+1, :, 2] == groups[cap+1, 0, 2]).all()
        n = (cap - start)//2
        rings = groups[start:start+n, :, 2].mean(axis=1)
        line = np.vstack([rings, groups[cap+1, 0, 2]])
        yield line
        start = cap + 2
    assert start == len(groups)


def check(file):
    raw = gzip.decompress(file.read_bytes())
    a = 4 + int.from_bytes(raw[:4], 'little')
    h = json.loads(raw[4:a])
    packed = np.frombuffer(raw, '<u2', h['vertices']*3, a).reshape(-1, 3)
    xyz = (packed*h['scale'] + h['origin'])*10/SIZE + CENTER
    indices = np.frombuffer(raw, '<u2', h['indices'], a+6*h['vertices'])
    meshes = {}
    for kind, name, v, count, i, length in h['parts']:
        faces = indices[i:i+length].reshape(-1, 3)
        assert faces.max() < count
        meshes[kind, name.lower()] = xyz[v:v+count][faces]
    anatomy = {p[1]: p for p in solids()}
    bone = ground()[2]
    total = direct = 0
    for name, art, vein, _, mode in territories():
        key = 'white matter structure of cerebral hemisphere' if mode == 'brain' else name
        box, mask = coarse(anatomy[key], .25)
        base = np.array([s.start for s in box])
        for kind, parents in [('arteries', art), ('veins', vein)]:
            if not parents:
                continue
            label = {'superficial':'superficial veins', 'portal':'portal branches'}.get(mode, kind)
            title = name+' — '+label
            tri = meshes[kind, title]
            p = tri.reshape(-1, 3)
            assert skin_depth(p).min() > 0, title
            assert sample(bone, p).min() > .05, title
            roots = cKDTree(np.vstack([meshes[kind, n].mean(axis=1) for n in parents.split('|')]))
            previous = []
            for line in tubes(tri):
                # A child must land on a parent face or a previously checked
                # centreline in the same tree. Test in the decoded millimetre frame.
                if roots.query(line[0])[0] < .08:
                    direct += 1
                else:
                    assert previous, title
                    # The tube sweep may resample longitudinally. Measure
                    # the distance to each segment, not just the ring centres.
                    a = np.vstack([prev[:-1] for prev in previous])
                    edge = np.vstack([np.diff(prev, axis=0) for prev in previous])
                    t = np.clip(((line[0]-a)*edge).sum(1)/(edge*edge).sum(1), 0, 1)
                    dist = np.linalg.norm(a+t[:, None]*edge-line[0], axis=1).min()
                    assert dist < .16, (title, 'gap', dist)
                v = np.diff(line, axis=0)
                v /= np.linalg.norm(v, axis=1)[:, None]
                assert np.min((v[1:]*v[:-1]).sum(1)) > .65, (title, 'bend')
                if mode != 'superficial':
                    cell = np.floor((line[-1]-LOW)/CELL).astype(int)-base
                    assert mask[tuple(cell)], (title, 'tip')
                previous.append(line)
                total += 1
            assert previous, title
    print(total, 'branches,', direct, 'attached to existing vessels,', total-direct, 'daughter branches')


if __name__ == '__main__':
    check(Path(sys.argv[1]) if len(sys.argv) > 1 else OUT/'vessels.bin')
