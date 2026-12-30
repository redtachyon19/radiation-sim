"""Reads the Jason Duval model into one file of plain arrays, without Blender. See docs/body.md.

The cap, clothes, beard, body hair and tattoo of the model are left out."""
import sys

import numpy as np

from blend import Blend

MESHES = {'body': 'Jason Duval', 'lashes': 'Eyelashes', 'hair': 'Hair Under Hat', 'curls': 'Pubic hair'}
KINDS = {3: '<i4', 6: ('<f4', 2), 7: ('<f4', 3)}


def attributes(blend, mesh):
    store = mesh['attribute_storage']
    out = {}
    for a in blend.many(store, 'dna_attributes', 'Attribute')[:store['dna_attributes_num']]:
        if a['data_type'] in KINDS and a['data']:
            name = blend.array(a, 'name', 'u1').tobytes().split(b'\0')[0].decode()
            out[name] = blend.array(a['data'], 'data', KINDS[a['data_type']], a['data']['size'])
    return out


def main(source, target):
    blend, out = Blend(source), {}
    objects = {o.name: o for o in blend.all('OB')}
    names, parents, heads = [], [], []

    def walk(bones, parent):
        for bone in blend.chain(bones, 'Bone'):
            names.append(bone['name'])
            parents.append(parent)
            heads.append(bone['arm_head'] * 1000)
            walk(bone['childbase'], bone['name'])
    walk(objects['Jason rig']['data']['bonebase'], '')
    out.update(bones=np.array(names), parents=np.array(parents), heads=np.array(heads))
    for key, name in MESHES.items():
        thing = objects[name]
        mesh = thing['data']
        have = attributes(blend, mesh)
        starts = blend.array(mesh, 'poly_offset_indices', '<i4', mesh['totpoly'] + 1)
        size = np.diff(starts)
        assert set(np.unique(size)) <= {3, 4}
        loops = starts[:-1, None] + np.minimum(np.arange(4), size[:, None] - 1)
        # The hair is held by a bone that has not moved, so only its own place and size count.
        out[f'{key}_points'] = (have['position'] * thing['size'] + thing['loc']) * 1000
        out[f'{key}_quads'] = have['.corner_vert'][loops]
        out[f'{key}_maps'] = loops
        out[f'{key}_material'] = have['material_index'] if 'material_index' in have else np.zeros(len(size), int)
        pointers = blend.array(mesh, 'mat', '<u8', mesh['totcol'])
        out[f'{key}_materials'] = np.array([blend.follow(int(p), 'Material', mesh.at).name for p in pointers])
        for layer, values in have.items():
            if values.ndim == 2 and values.shape[1] == 2:
                out[f'{key}_uv' if f'{key}_uv' not in out else f'{key}_uv {layer}'] = values
        if key == 'body':
            shapes = {k['name']: blend.array(k, 'data', ('<f4', 3), k['totelem']) for k in blend.chain(mesh['key']['block'], 'KeyBlock') if k['name'].startswith(('Basic', 'Foreskin'))}
            out.update({f'foreskin_{n[-1]}': (shape - shapes['Basic']) * 1000 for n, shape in shapes.items() if n != 'Basic'})
            out['groups'] = np.array([g['name'] for g in blend.chain(mesh['vertex_group_names'], 'bDeformGroup')])
            layer = next(x for x in blend.many(mesh['vdata'], 'layers', 'CustomDataLayer') if x['type'] == 2)
            pair = np.dtype([('group', '<u4'), ('weight', '<f4')])
            rows = []
            for i, v in enumerate(blend.many(layer, 'data', 'MDeformVert')[:mesh['totvert']]):
                if v['totweight']:
                    rows += [(i, *w) for w in blend.array(v, 'dw', pair, v['totweight']).tolist() if w[1] > 1e-4]
            out['weights'] = np.array(rows)
        print(key, out[f'{key}_points'].shape, out[f'{key}_points'].min(0).round(), out[f'{key}_points'].max(0).round(), [k for k in out if k.startswith(key)])
    np.savez_compressed(target, **out)


if __name__ == '__main__':
    main(*sys.argv[1:3])
