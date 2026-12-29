"""Reads the Panam Palmer model by Kenjjoo (@KenjjooNSFW), used with permission. Run inside Blender: see docs/body.md."""
import sys

import bpy
import numpy as np

MESHES = {'body': 'Panam Mesh', 'hair': 'Panam Hair Mesh', 'brows': 'Panam Eyebrow Mesh', 'lashes': 'Panam Eyelashes Mesh'}

out = {}
rig = bpy.data.objects['Panam Palmer_RIG']
out['bones'] = np.array([b.name for b in rig.pose.bones])
out['parents'] = np.array([b.parent.name if b.parent else '' for b in rig.pose.bones])
out['heads'] = np.array([rig.matrix_world @ b.head for b in rig.pose.bones]) * 1000
for key, name in MESHES.items():
    thing = bpy.data.objects[name]
    for modifier in thing.modifiers:
        if modifier.type in ('SUBSURF', 'MASK'):
            modifier.show_viewport = False
    mesh = thing.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    assert len(mesh.vertices) == len(thing.data.vertices)
    uv = mesh.uv_layers[0].data
    quads, maps = [], []
    for face in mesh.polygons:
        corner, loop = list(face.vertices), list(face.loop_indices)
        assert len(corner) in (3, 4)
        quads.append(corner + corner[-1:] * (4 - len(corner)))
        maps.append(loop + loop[-1:] * (4 - len(loop)))
    out[f'{key}_points'] = np.array([thing.matrix_world @ v.co for v in mesh.vertices]) * 1000
    out[f'{key}_quads'] = np.array(quads)
    out[f'{key}_maps'] = np.array(maps)
    out[f'{key}_uv'] = np.array([tuple(u.uv) for u in uv])
    out[f'{key}_material'] = np.array([face.material_index for face in mesh.polygons])
    out[f'{key}_materials'] = np.array([m.name for m in thing.data.materials])
    if key == 'body':
        out['groups'] = np.array([g.name for g in thing.vertex_groups])
        out['weights'] = np.array([(i, g.group, g.weight) for i, v in enumerate(thing.data.vertices) for g in v.groups if g.weight > 1e-4])
np.savez_compressed(sys.argv[-1], **out)
