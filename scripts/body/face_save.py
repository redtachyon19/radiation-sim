"""Transfer the editor's rig displacements through Panam's mesh subdivision."""
from pathlib import Path
import json
import subprocess

import numpy as np
from scipy.spatial import cKDTree
import panam


def face_offsets(preset, header, xyz, indices):
    here = Path(__file__).parent
    data = json.loads((here / 'face-data.json').read_text())
    raw = subprocess.check_output(['node', here / 'face-deltas.js'], input=json.dumps(preset).encode())
    remaining = np.frombuffer(raw, '<f8').reshape(-1, 3)
    model = panam.load()
    base = {key: model[key + '_points'].astype(float) for key in ('body', 'hair', 'brows', 'lashes')}
    posed = {key: p.copy() for key, p in base.items()}
    for part in data['parts']:
        if not part['ref'] or part['tex'] == 'cornea':
            continue
        key = part['tex'] if part['tex'] in ('brows', 'lashes') else 'body'
        p = np.asarray(part['p']).reshape(-1, 3)
        uv = np.asarray(part['uv']).reshape(-1, 2)
        # The editor centers each mesh. Match UVs to recover its translation,
        # then identify source vertices in 3D, including duplicated UV seams.
        maps = model[key + '_maps']
        corners = model[key + '_uv'][maps]
        faces = model[key + '_quads'].ravel()
        dist, ids = cKDTree((corners.reshape(-1, 2)+.01)%1).query((uv+.01)%1)
        good = dist < 1e-4
        shift = np.median((base[key][faces[ids]]-p)[good], axis=0)
        error, source = cKDTree(base[key]).query(p+shift)
        if not np.all(error < .01):
            raise ValueError('Face editor does not match source mesh')
        posed[key][source] = base[key][source] + remaining[:len(p)]
        remaining = remaining[len(p):]
    assert not len(remaining)
    offsets = np.zeros_like(xyz, dtype=float)
    neutral, active = panam.skin_pieces(model, base), panam.skin_pieces(model, posed)
    for meta, original, edited in zip(header['parts'], neutral, active, strict=True):
        _, _, v, n, i, length, tex = meta
        section = slice(v,v+n)
        if tex != original[2] or n != len(original[3]) or not np.array_equal(indices[i:i+length], original[4].ravel()):
            raise ValueError('Face topology mismatch')
        if tex == 'head':
            # Fit the uniform source-to-simulator scale without reposing the body.
            source = original[3] - original[3].mean(0)
            target = (xyz[section] - xyz[section].mean(0)) * header['scale']
            scale = (source * target).sum() / (source * source).sum()
            if not np.allclose(source*scale, target, atol=header['scale']*2):
                raise ValueError('Incompatible face baseline')
        offsets[section] = (edited[3] - original[3]) * scale
    return offsets
