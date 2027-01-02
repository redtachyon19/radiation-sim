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


def shape_library(count):
    data = gzip.decompress(Path(__file__).with_name('body-shapes.bin').read_bytes())
    start = 4 + int.from_bytes(data[:4], 'little')
    shapes = []
    for _, _, _, size, scale, _ in json.loads(data[4:start]):
        ids = np.frombuffer(data, '<u4', size, start)
        if size == 0 or ids[-1] >= count:
            raise ValueError('Incompatible body shape')
        moves = np.frombuffer(data, '<i2', 3 * size, start + 4 * size).reshape(-1, 3)
        shapes.append((ids, moves, scale))
        start += 10 * size + 2 * (size % 2)
    if start != len(data):
        raise ValueError('Invalid shape library')
    return shapes


def muscle_offsets(preset, count):
    data = gzip.decompress(Path(__file__).with_name('muscle-morphs.bin').read_bytes())
    start = 4 + int.from_bytes(data[:4], 'little')
    meta = json.loads(data[4:start])
    controls = len(meta['controls'])
    extra = shape_library(count)
    if meta['count'] != count or not isinstance(preset, list) or len(preset) > controls + len(extra):
        raise ValueError('Invalid muscle preset')
    samples = np.frombuffer(data, '<i2', offset=start).reshape(controls, count, 3)
    result = np.zeros((count, 3))
    seen = set()
    for index, amount in preset:
        if type(index) is not int or not 0 <= index < controls + len(extra) or index in seen or type(amount) is not int or not 0 <= amount <= 100:
            raise ValueError('Invalid slider')
        seen.add(index)
        if index < controls:
            result += samples[index] * (meta['scale'] * amount / 100)
        else:
            ids, moves, scale = extra[index - controls]
            result[ids] += moves * (scale * amount / 100)
    return result


def bake(originals, weights, face=None, muscles=None):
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
            if face:
                from face_save import face_offsets
                offsets += face_offsets(face, h, xyz, faces)
            if muscles:
                offsets += muscle_offsets(muscles, n)
            # Widen the packed coordinate grid if the pose exceeds its bounds.
            target = old.astype(float) + offsets / h['scale']
            low = np.minimum(0, np.floor(target.min(0)))
            factor = max(1., float((target.max(0) - low).max()) / 65535)
            repack = factor > 1 or low.any()
            grid = h['origin'], h['scale'], h['uv']
        else:
            assert grid == (h['origin'], h['scale'], h['uv'])
        for part, (organ, _, v, count, i, length, *_) in enumerate(h['parts']):
            if not repack and not muscles and organ != 'skin' and not (face and h['parts'][part][-1] in ('eyes', 'lashes', 'brows')):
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
            points = np.rint((target[section] - low) / factor)
            assert np.all((points >= 0) & (points <= 65535))
            xyz[section] = points
            changed = np.any(offsets[section] != 0, axis=1) if repack else np.any(points != old[section], axis=1)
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
            ids = v + touched[valid].astype(int)
            vec[(vec * normals[ids]).sum(axis=1) < 0] *= -1
            normals[ids] = np.rint(vec * 32767)
        if not level:
            full, full_normals = xyz, normals
        if repack:
            h['origin'] = (np.array(h['origin']) + low * h['scale']).tolist()
            h['scale'] *= factor
            meta = json.dumps(h).encode()
            meta += b' ' * (-len(meta) % 4)
            blob = len(meta).to_bytes(4, 'little') + meta + blob[start:]
        result.append(original if not repack and np.array_equal(old, xyz) else gzip.compress(blob, 6, mtime=0))
    return result


def hashes(items):
    return [hashlib.sha256(item).hexdigest() for item in items]


def save(payload, facial=False, muscular=False):
    CACHE.mkdir(exist_ok=True, parents=True)
    paths = [DATA / f for f in FILES]
    current = [p.read_bytes() for p in paths]
    state = STATE.read_bytes() if STATE.exists() else None
    prior = json.loads(state) if state else {}
    originals = [(CACHE / f).read_bytes() for f in FILES] if state else current
    if state and (prior['base'] != hashes(originals) or hashes(current) not in [prior['current'], prior['base']]):
        raise ValueError('Mesh changed externally')
    reset = hashes(current) == hashes(originals)
    weights = ([19, 8] if reset else prior['weights']) if facial or muscular else payload
    muscles = payload if muscular else prior.get('muscles', [])
    face = payload if facial else prior.get('face', [])
    if not isinstance(weights, list) or len(weights) != 2 or not all(type(x) is int and 0 <= x <= 100 for x in weights):
        raise ValueError('Invalid weights')
    if not isinstance(face, list):
        raise ValueError('Invalid face')
    updated = bake(originals, weights, face, muscles)
    # The built preview can retain a saved body even after a source checkout.
    # Keep that body intact on a face-only save.
    preview_weights = prior.get('previewWeights', prior.get('weights', weights)) if facial or muscular else weights
    preview = updated if preview_weights == weights else bake(originals, preview_weights, face, muscles)
    writes = {}
    if not state:
        writes.update((CACHE / f, data) for f, data in zip(FILES, originals))
    for i, (path, before, after) in enumerate(zip(paths, current, updated)):
        if before != after:
            writes[path] = after
        for asset in (ROOT / 'dist/assets').glob(path.stem + '-*.bin'):
            content = asset.read_bytes()
            if content == before:
                writes[asset] = after
            elif state and hashes([content])[0] == prior.get('preview', prior['current'])[i]:
                writes[asset] = preview[i]
    writes[STATE] = json.dumps(dict(weights=weights, face=face, muscles=muscles, base=hashes(originals), current=hashes(updated),
                                   preview=hashes(preview), previewWeights=preview_weights)).encode()
    if current != [p.read_bytes() for p in paths]:
        raise ValueError('Body changed during save')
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
    save(json.load(sys.stdin), '--face' in sys.argv, '--muscles' in sys.argv)
