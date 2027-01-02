"""Bake editor weights into the two simulator meshes without regenerating textures."""
from pathlib import Path
import gzip
import hashlib
import json
import os
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'src/body/data/female'
CACHE = ROOT / '.cache/panam-editor'
STATE = CACHE / 'state.json'
FILES = ('skin.bin', 'light-skin.bin')


def bake(originals, weights):
    morph = json.loads(Path(__file__).with_name('panam-morphs.json').read_text())
    rows = np.array(morph['rows'])
    delta = (rows[:, 1:4] * (weights[0] - 19) + rows[:, 4:] * (weights[1] - 8)) / (100 * morph['scale'])
    result = []
    lookup = {}
    for level, original in enumerate(originals):
        blob = bytearray(gzip.decompress(original))
        start = 4 + int.from_bytes(blob[:4], 'little')
        h = json.loads(blob[4:start])
        n = h['vertices']
        after = start + n * 6 + h['indices'] * 2
        xyz = np.frombuffer(blob, '<u2', n * 3, start).reshape(-1, 3)
        faces = np.frombuffer(blob, '<u2', h['indices'], start + n * 6)
        uv = np.frombuffer(blob, '<u2', n * 2, after).reshape(-1, 2)
        normals = np.frombuffer(blob, '<i2', n * 3, after + n * 4).reshape(-1, 3)
        old = xyz.copy()
        if not level:
            assert sum(p[3] for p in h['parts'] if p[0] in ('skin', 'eyes')) == morph['count']
            offsets = np.zeros((n, 3))
            offsets[rows[:, 0].astype(int)] = delta
            grid = h['origin'], h['scale'], h['uv']
        else:
            assert grid == (h['origin'], h['scale'], h['uv'])
        for part, (organ, _, v, count, i, length, *_) in enumerate(h['parts']):
            if organ != 'skin':
                continue
            section = slice(v, v + count)
            keys = np.column_stack((old[section], uv[section], normals[section])).astype('<u2').view('V16').ravel()
            if level:
                for j, key in enumerate(keys, v):
                    source = lookup[part, key.tobytes()]
                    xyz[j], normals[j] = full[source], full_normals[source]
                continue
            for j, key in enumerate(keys, v):
                lookup[part, key.tobytes()] = j
            points = np.rint(old[section] + offsets[section] / h['scale'])
            assert np.all((points >= 0) & (points <= 65535))
            xyz[section] = points
            changed = np.any(points != old[section], axis=1)
            if not changed.any():
                continue
            triangles = faces[i:i+length].reshape(-1, 3)
            touched = np.unique(triangles[changed[triangles].any(axis=1)])
            a, b, c = points[triangles].transpose(1, 0, 2)
            cross = np.cross(b-a, c-a)
            sums = np.zeros_like(points)
            for column in triangles.T:
                np.add.at(sums, column, cross)
            vec = sums[touched]
            lengths = np.linalg.norm(vec, axis=1)
            valid = lengths > 0
            vec = vec[valid] / lengths[valid, None]
            ids = v + touched[valid]
            vec[(vec * normals[ids]).sum(axis=1) < 0] *= -1
            normals[ids] = np.rint(vec * 32767)
        if not level:
            full, full_normals = xyz, normals
        result.append(original if np.array_equal(old, xyz) else gzip.compress(blob, 6, mtime=0))
    return result


def hashes(items):
    return [hashlib.sha256(item).hexdigest() for item in items]


def save(weights):
    if not isinstance(weights, list) or len(weights) != 2 or not all(type(x) is int and 0 <= x <= 100 for x in weights):
        raise ValueError('Invalid weights')
    CACHE.mkdir(exist_ok=True, parents=True)
    paths = [DATA / f for f in FILES]
    current = [p.read_bytes() for p in paths]
    state = STATE.read_bytes() if STATE.exists() else None
    if state:
        prior = json.loads(state)
        originals = [(CACHE / f).read_bytes() for f in FILES]
        if prior['current'] != hashes(current) or prior['base'] != hashes(originals):
            raise ValueError('Mesh changed externally')
    else:
        originals = current
    updated = bake(originals, weights)
    writes = {}
    if not state:
        writes.update((CACHE / f, data) for f, data in zip(FILES, originals))
    for path, before, after in zip(paths, current, updated):
        if before == after:
            continue
        writes[path] = after
        # Only refresh local preview copies matching the exact previous mesh.
        for asset in (ROOT / 'dist/assets').glob(path.stem + '-*.bin'):
            if asset.read_bytes() == before:
                writes[asset] = after
    writes[STATE] = json.dumps(dict(weights=weights, base=hashes(originals), current=hashes(updated))).encode()
    undo = {}
    try:
        for path, data in writes.items():
            temp = CACHE / (path.name + '.tmp')
            temp.write_bytes(data)
            undo[path] = path.read_bytes() if path.exists() else None
            os.replace(temp, path)
    except Exception:
        for path, data in reversed(list(undo.items())):
            if data is None:
                path.unlink(missing_ok=True)
            else:
                path.write_bytes(data)
        raise


if __name__ == '__main__':
    save(json.load(sys.stdin))
