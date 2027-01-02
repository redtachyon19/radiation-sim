import gzip
import json
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

os.environ.setdefault('SEX', 'male')

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

import shaft_veins
import follow
import resting
from resting import CM, PRESETS, ROOT

OUT = ROOT / 'src/body/data/male'
STEPS = 9
INSIDE = {'organs': ('penis', 'Urethra'), 'vessels': (), 'fat': ()}


def layer(name):
    blob = gzip.decompress((OUT / f'{name}.bin').read_bytes())
    n = int.from_bytes(blob[:4], 'little')
    meta, start = json.loads(blob[4:4 + n]), 4 + n
    v, i = meta['vertices'], meta['indices']
    points = np.frombuffer(blob, '<u2', v * 3, start).reshape(-1, 3) * meta['scale'] + meta['origin']
    faces = np.frombuffer(blob, '<u2', i, start + v * 6).reshape(-1, 3).astype(int)
    uv = np.frombuffer(blob, '<u2', v * 2, start + v * 6 + i * 2).reshape(-1, 2) * meta['uv'][2] + meta['uv'][:2] if 'uv' in meta else None
    normals = np.frombuffer(blob, '<i2', v * 3, start + v * 10 + i * 2).reshape(-1, 3) / 32767 if 'uv' in meta else None
    return meta['parts'], points, faces, uv, normals


def between(a, b, t):
    mix = lambda x, y: [mix(p, q) for p, q in zip(x, y)] if isinstance(x, list) else x + t * (y - x)
    return {k: mix(a[k], b[k]) for k in a}


def work_out(presets=None, output=OUT):
    from jason import SKIN, is_
    from pelvic_vessels import MOVING, STATIC, anchor_motion, jobs
    from mesh import finer, normals_of
    if presets is None:
        presets = json.loads(PRESETS.read_text())
    built = json.loads(resting.BUILT.read_text())
    model = dict(np.load(ROOT / '.cache/Jason/jason.npz'))
    points, line, share = model['body_points'].astype(float), resting.straight(model), resting.shares(model)
    shapes, girth = [model[f'foreskin_{n}'] for n in resting.FORESKIN], resting.around(line, points, share)
    hooded = resting.hood(points, resting.own_quads(model), share, shapes[-1])
    steps = [between(presets['flaccid'], presets['erect'], t) for t in np.linspace(0, 1, STEPS)]
    rows = is_(model, *SKIN)

    def shaped(s):
        fine, quads, corners, kind = finer(model, resting.rest(points, line, share, girth, shapes, hooded, s)[0], 'body', rows, 1)
        return fine * CM, normals_of(fine, quads), quads, corners, kind
    base, facing, quads, corners, kind = shaped(built)
    own = finer(dict(model, body_uv=model['body_uv Dicktator UVs v2']), points, 'body', rows, 1)[2]
    ways = [shaped(s)[:2] for s in steps]
    move, turn = np.stack([p - base for p, _ in ways]), np.stack([n - facing for _, n in ways])
    names = model['body_materials'].tolist()
    free = finer(model, share, 'body', rows, 1)[0].sum(1) > 0.98

    parts, app, faces, uv, normals = layer('skin')
    shifts = []
    out, moved, curls = [], np.zeros((STEPS, len(app), 3)), []
    for number, (organ, title, a, n, b, m, texture) in enumerate(parts):
        if texture == 'curls':
            curls.append((number, a, n, faces[b // 3:(b + m) // 3]))
        starts = {'groin': 'Jason', 'torso': 'Torso'}.get(texture)
        if not starts:
            continue
        mine = np.isin(kind, [i for i, t in enumerate(names) if t.startswith(starts)])
        places = (own if texture == 'groin' else corners)[mine].reshape(-1, 2)
        far, at = cKDTree(places - np.floor(places.min(0) + 1e-6)).query(uv[a:a + n])
        ids = quads[mine].ravel()[at]
        change = np.where((far < 1e-4)[None, :, None], move[:, ids], 0)
        used = np.flatnonzero(np.linalg.norm(change, axis=2).max(0) > 0.005)
        held = np.flatnonzero(free[ids] & (far < 1e-4))
        if len(held):
            gap = app[a:a + n][held] - base[ids[held]]
            shifts.append(np.median(gap, 0))
            gap = np.linalg.norm(gap - np.median(gap, 0), axis=1)
            print(texture, len(used), 'points move. The free part differs from the built body by', np.percentile(gap, [50, 95, 100]).round(3), 'cm')
            if np.percentile(gap, 95) > 0.15:
                raise SystemExit('The body in the app was built with another shape than expected. Run: npm run data:male')
        moved[:, a:a + n] = change
        if texture == "groin":
            shaft = app[a:a+n], faces[b//3:(b+m)//3], uv[a:a+n], change
        tilt = normals[a:a + n][used] + turn[:, ids[used]]
        out.append(('skin', number, used, change[:, used], tilt / np.maximum(np.linalg.norm(tilt, axis=2), 1e-9)[..., None]))
    skin = np.concatenate([np.arange(a, a + n) for _, _, a, n, _, _, t in parts if t in ('groin', 'torso')])
    tree = cKDTree(app[skin])
    for number, a, n, f in curls:
        sides = np.concatenate([f[:, [0, 1]], f[:, [1, 2]]])
        _, strand = connected_components(coo_matrix((np.ones(len(sides)), sides.T), (n, n)), directed=False)
        far, near = tree.query(app[a:a + n])
        order = np.lexsort((far, strand))
        root = order[np.unique(strand[order], return_index=True)[1]]
        change = moved[:, skin[near[root]]][:, strand]
        used = np.flatnonzero(np.linalg.norm(change, axis=2).max(0) > 0.005)
        out.append(('skin', number, used, change[:, used], None))
    shift, own_skin = shifts[0], model['body_quads'][is_(model, 'Torso', 'Legs', 'Jason')]
    bare = [resting.rest(points, line, share, girth, shapes, hooded, s)[0][own_skin][:, [[0, 1, 2], [0, 2, 3]]].reshape(-1, 3, 3) for s in steps]
    feeders = {title+' '+kind: source for _,title,_,art,vein,_ in jobs()
               for kind,source in [('arteries',art),('veins',vein)]}
    trunks = {}
    for name, wanted in INSIDE.items():
        parts, inner, triangles, *_ = layer(name)
        for number, (organ, title, a, n, b, m, *_) in enumerate(parts):
            if wanted and not any(w in title for w in wanted):
                continue
            if name == 'vessels' and ('internal pudendal' in title or title.startswith(STATIC) or title == shaft_veins.TITLE):
                continue
            if name == 'organs' or (name == 'vessels' and ('of penis' in title or title.startswith(MOVING))):
                here = inner[a:a + n]
                goals = [follow.seated((follow.in_app(here, built, s, shift) - shift) / CM, skin_now) * CM + shift for s, skin_now in zip(steps, bare)]
                change = np.stack(goals) - here
                if name == 'vessels':
                    blend = np.clip((-here[:, 1] - 9.0) / 2.6, 0, 1)
                    change *= (blend**2 * (3 - 2 * blend))[:, None]
                    faces = triangles[b//3:(b+m)//3]
                    if title.startswith(MOVING):
                        anchor_motion(here, faces, change, *trunks[feeders[title]])
                    else:
                        trunks[title] = here, faces, change
                used = np.flatnonzero(np.linalg.norm(change, axis=2).max(0) > 0.005)
                if len(used):
                    out.append((name, number, used, change[:, used], None))
                continue
            far, near = tree.query(inner[a:a + n], k=16)
            weight = 1 / (far + 0.05) ** 2
            change = np.einsum('ij,sijk->sik', weight / weight.sum(1, keepdims=True), moved[:, skin[near]])
            used = np.flatnonzero(np.linalg.norm(change, axis=2).max(0) > 0.02)
            if len(used):
                out.append((name, number, used, change[:, used], None))
    out.append(shaft_veins.append(output, *shaft, trunks[shaft_veins.SOURCE]))
    scale = max(np.abs(c).max(initial=0) for *_, c, _ in out) / 32767 or 1
    header, blobs = [], []
    for name, number, used, change, tilt in out:
        header.append([name, number, len(used), tilt is not None])
        blobs += [used.astype('<u2').tobytes(), np.round(change / scale).astype('<i2').tobytes()] + ([np.round(tilt * 32767).astype('<i2').tobytes()] if tilt is not None else [])
    meta = json.dumps(dict(steps=STEPS, scale=float(scale), scanned=built == presets['flaccid'], parts=header)).encode()
    meta += b' ' * (-(len(meta) + 4) % 4)
    (output / 'presets.bin').write_bytes(gzip.compress(b''.join([len(meta).to_bytes(4, 'little'), meta, *blobs]), 9, mtime=0))
    print('presets', header, (output / 'presets.bin').stat().st_size // 1024, 'KB')


def save_preset(which, new):
    if which not in ('flaccid', 'erect'):
        raise ValueError('Unknown pelvic state')
    old = PRESETS.read_bytes()
    presets = json.loads(old)
    shape = {key: new[key] for key in presets[which]}
    for key, value in shape.items():
        expected = presets[which][key]
        if isinstance(expected, list):
            if not isinstance(value, list) or len(value) != len(expected):
                raise ValueError('Invalid shape')
        else:
            value = [value]
        if not all(type(x) in (int, float) and np.isfinite(x) for x in value):
            raise ValueError('Invalid shape')
    resting.check(shape)
    presets[which] = shape
    # Build off to the side so an invalid shape cannot leave a partial save.
    files = [OUT / 'presets.bin', OUT / 'vessels.bin']
    before = {path: path.read_bytes() for path in [PRESETS, *files]}
    with TemporaryDirectory(dir=ROOT / '.cache') as directory:
        stage = Path(directory)
        (stage / 'vessels.bin').write_bytes(before[files[1]])
        work_out(presets, stage)
        changes = {PRESETS: (json.dumps(presets, indent=1) + '\n').encode()}
        for path in files:
            data = (stage / path.name).read_bytes()
            if data == before[path]:
                continue
            changes[path] = data
            # Update only the matching male assets in the local production preview.
            for asset in (ROOT / 'dist/assets').glob(path.stem + '-*.bin'):
                if asset.read_bytes() == before[path]:
                    before[asset] = before[path]
                    changes[asset] = data
        if PRESETS.read_bytes() != old or any(path.read_bytes() != data for path, data in before.items()):
            raise RuntimeError('Mesh files changed during save. Try again.')
        written = []
        try:
            for path, data in changes.items():
                if data == before[path]:
                    continue
                temp = stage / 'next'
                temp.write_bytes(data)
                os.replace(temp, path)
                written.append(path)
        except BaseException:
            for path in reversed(written):
                path.write_bytes(before[path])
            raise


if __name__ == '__main__':
    if sys.argv[1:2] == ['save']:
        save_preset(sys.argv[2], json.load(sys.stdin))
    else:
        work_out()
