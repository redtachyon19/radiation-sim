"""Fit thebuggeddev/anatomy's pancreas to the female CT surface, in cm.

Run node decode-organ.mjs pancreas.glb /tmp/pancreas first, then
SEX=female python3 organ_detail.py /tmp/pancreas after exporting the organs.
The separate duct and the segmented clinical grid retain their own topology.
"""
import gzip
import pickle
from pathlib import Path
import struct
import sys

import numpy as np
from scipy import ndimage as ndi
import trimesh
from parts import CACHE, SEX
from solids import LOW, STEP
from tissues import unpack, ORGAN
from export import CENTER, SIZE

OUT = Path(__file__).resolve().parents[2] / 'src/body/data/female'


def target():
    if SEX != 'female':
        raise ValueError('Set SEX=female')
    parts = pickle.loads((CACHE/'solids.pkl').read_bytes())
    row = next(r for r in parts if r[1] == 'pancreas')
    _, _, box, occupied = unpack(row)
    # These are painted before the pancreas. Retain their independent
    # boundaries even in a voxel where the final label favours the pancreas.
    posterior = np.zeros_like(occupied)
    for other in parts:
        if other[2] not in ('glands','lymph','nerves'):
            continue
        start = np.maximum(row[3],other[3])
        end = np.minimum(np.add(row[3],row[4]),np.add(other[3],other[4]))
        if np.all(start < end):
            region = lambda p: tuple(map(slice,start-p[3],end-p[3]))
            obstacle = unpack(other)[3][region(other)]
            if other[2] == 'glands' or 'para-aortic' in other[1]:
                posterior[region(row)] |= occupied[region(row)] & obstacle
            occupied[region(row)] &= ~obstacle
    # Keep the posterior surface in front of the adrenal and para-aortic
    # nodes. Do not pull the texture around to the far side of a gland.
    behind = np.maximum.accumulate(posterior,axis=1)
    occupied &= ~behind
    # Respect the finalized labels of vessels, ducts and neighbouring organs.
    with np.load(CACHE/'tissues.npz') as grid:
        labels = grid['organ'][box]
        tissue = np.pad(occupied & (labels == ORGAN['pancreas']),14)
        # Preserve intrapancreatic vessels. Force the surface clear of other organs.
        mask = np.pad(occupied & np.isin(labels,[ORGAN[k] for k in ('pancreas','arteries','veins')]),14)
    origin = (LOW + (np.asarray(row[3])-14+.5)*STEP - CENTER)*SIZE/10
    spacing = STEP*SIZE/10
    edt = ndi.distance_transform_edt
    depth = edt(mask,sampling=spacing)-edt(~mask,sampling=spacing)
    field = ndi.gaussian_filter(depth,.115/spacing)
    vascular = ndi.gaussian_filter(edt(tissue,sampling=spacing)-edt(~tissue,sampling=spacing),.15/spacing)
    from skimage.measure import marching_cubes
    shell = marching_cubes(field,0,spacing=spacing)[0]+origin
    return shell, .1*field + .9*vascular, spacing, origin, mask, tissue


from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation
from scipy.sparse import csr_matrix


def register(base, faces, field, sp, org, mask, tissue):
    def inside(points):
        indices = np.floor((points-org)/sp+.5).astype(int)
        valid = ((indices >= 0) & (indices < mask.shape)).all(1)
        valid[valid] = mask[tuple(indices[valid].T)]
        return valid

    # Diffuse changes over neighbours in the undeformed model, not
    # across folds that only come close together in the fitted body.
    q=base.copy()
    def sampler(a,at):
        return ndi.map_coordinates(a,at,order=1,mode='nearest')
    for radius,count,k in [(.45,20,100),(.26,16,48),(.14,12,24)]:
        dist,ids=cKDTree(base).query(base,k=k)
        w=np.exp(-(dist/radius)**2)
        blend=csr_matrix(((w/w.sum(1,keepdims=True)).ravel(),ids.ravel(),np.arange(0,ids.size+1,k)),shape=(len(base),len(base)))
        D=ndi.gaussian_filter(field,radius*.55/sp)
        G=np.gradient(D,*sp)
        for i in range(count):
            at=((q-org)/sp).T
            grad=np.column_stack([sampler(g,at) for g in G])
            grad/=np.maximum(np.linalg.norm(grad,axis=1,keepdims=True),.24)
            depth=sampler(D,at)
            shift=grad*np.clip(.10-depth,-.028,.17)[:,None]
            delta=q-base+shift*.65
            for _ in range(3):delta=blend@delta
            q=base+delta
    cells=org+np.argwhere(tissue)*sp
    tree=cKDTree(cells)
    for _ in range(8):
        q=base+blend@(q-base)
    for _ in range(4):
        bad=~tissue[tuple(np.floor((q-org)/sp+.5).astype(int).T)]
        delta=np.zeros_like(q);delta[bad]=cells[tree.query(q[bad])[1]]-q[bad]
        q+=.12*delta+.88*(blend@delta)
    G=np.gradient(ndi.gaussian_filter(mask.astype(float),.22/sp),*sp)
    for i in range(40):
        bad=~inside(q)
        bad[faces[~inside(q[faces].mean(1))].ravel()]=True
        if not bad.any():break
        at=((q-org)/sp).T
        grad=np.column_stack([sampler(g,at) for g in G])
        grad/=np.maximum(np.linalg.norm(grad,axis=1,keepdims=True),.1)
        q+=grad*(.021*bad+.027*(blend@bad))[:,None]
    if not inside(q).all() or not inside(q[faces].mean(1)).all():
        raise ValueError("Pancreas escapes the female organ mask")
    return q


def vertex_normals(points, faces):
    # Weld for shading only so normals agree across texture seams.
    welded, back = np.unique(points,axis=0,return_inverse=True)
    back = back.ravel()
    mesh = trimesh.Trimesh(welded,back[faces],process=False)
    return mesh.vertex_normals[back]


def build(folder):
    faces = np.fromfile(folder/'reduced','<u4').reshape(-1,3)
    keep, ids = np.unique(faces,return_inverse=True)
    faces = ids.reshape(-1,3)
    source = np.fromfile(folder/'pos','<i2').reshape(-1,4)[keep,:3].astype(float)
    uv = np.fromfile(folder/'uv','<u2').reshape(-1,2)[keep]
    # glTF +Y up, +Z anterior. The simulator uses +Z up, -Y anterior.
    # Similarity registration to Panam in cm, estimated from signed distances.
    # Preserve this unbent reference in the viewer for a like-for-like comparison.
    rotation = Rotation.from_rotvec([-.33609333, -.24310027, .13624815])
    source = source[:,[0,2,1]]*[1,-1,1]/32767
    original = rotation.apply(source*4.85921236) + [.70346155,-4.71353895,120.24119308]
    base = (original-[.7,-4.71,120.24])*[1.08,1,1.08]+[.52,-4.71,120.24]
    _, field, spacing, origin, mask, tissue = target()
    points = register(base, faces, field, spacing, origin, mask, tissue)
    original_normals = vertex_normals(original, faces)
    (OUT/'pancreas-original.bin').write_bytes(gzip.compress(
        original.astype('<f4').tobytes()+np.rint(original_normals*32767).astype('<i2').tobytes(),6,mtime=0))
    normals = vertex_normals(points, faces)
    mesh = trimesh.Trimesh(points,faces,process=False)
    print('Vertices',len(keep),'Faces',len(faces),'Volume',mesh.volume)
    if len(keep)>65535 or mesh.volume<=0:
        raise ValueError('Invalid fitted surface')
    data = [struct.pack('<II',len(keep),faces.size),points.astype('<f4').tobytes(),
            np.rint(normals*32767).astype('<i2').tobytes(),uv.tobytes(),faces.astype('<u2').tobytes()]
    for key in ('color','normal','rm'):
        image = (folder/(key+'.jpeg')).read_bytes()
        data.extend([struct.pack('<I',len(image)),image])
    (OUT/'pancreas-detail.bin').write_bytes(gzip.compress(b''.join(data),6,mtime=0))


if __name__ == '__main__':
    build(Path(sys.argv[1]))
