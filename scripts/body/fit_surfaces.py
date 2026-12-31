"""Bake thebuggeddev/anatomy surface detail onto the female organ shells.

For each of heart, liver, lungs and kidneys first run
node decode-organ.mjs PATH/heart.glb SCRATCH/heart (etc.), then
python3 fit_surfaces.py SCRATCH. This does not write the scan volume.
"""
import gzip
import json
import re
from pathlib import Path
import sys

import numpy as np
from PIL import Image
from scipy.spatial import cKDTree
from scipy.sparse import csr_matrix
import trimesh

OUT = Path(__file__).resolve().parents[2] / 'src/body/data/female'
SHELLS = {
    'heart': ['Wall of heart'],
    'liver': ['Liver'],
    'lungs': ['Upper lobe of right lung', 'Lower lobe of right lung', 'Middle lobe of lung',
              'Upper lobe of left lung', 'Lower lobe of left lung'],
    'kidneys': ['Right kidney', 'Left kidney'],
}


def segmented(layer='organs'):
    data = gzip.decompress((OUT/(layer+'.bin')).read_bytes())
    offset = 4 + int.from_bytes(data[:4], 'little')
    h = json.loads(data[4:offset])
    xyz = np.frombuffer(data, '<u2', h['vertices']*3, offset).reshape(-1,3)*h['scale'] + h['origin']
    idx = np.frombuffer(data, '<u2', h['indices'], offset+6*h['vertices'])
    return {name: (xyz[a:a+n], idx[b:b+m].reshape(-1,3).astype(int))
            for organ,name,a,n,b,m,*_ in h['parts'] if name in SHELLS.get(organ,[]) or (layer=='vessels' and re.search('coronary artery|cardiac vein',name,re.I) and 'septal' not in name.lower())}


def sample(folder, slot, uv):
    with Image.open(next(folder.glob(slot+'.*'))) as image:
        pixels = np.asarray(image.convert('RGB'))
        return pixels[tuple((uv[:,::-1]*(np.array(pixels.shape[:2])-1)).round().astype(int).T)]


def donor(folder):
    # Area samples inside each original triangle retain its UV island.
    pos = np.fromfile(folder/'pos','<i2').reshape(-1,4)[:,[0,2,1]]*[1.,-1.,1.]/32767
    faces = np.fromfile(folder/'faces','<u4').reshape(-1,3)
    uv = np.fromfile(folder/'uv','<u2').reshape(-1,2)/65535
    weights = np.array([[1,1,1],[4,1,1],[1,4,1],[1,1,4]],float)
    weights /= weights.sum(1,keepdims=True)
    def interpolate(a):
        return np.einsum('ij,kjl->kil',weights,a[faces]).reshape(-1,a.shape[1])
    q, tex = interpolate(pos), interpolate(uv)
    rgb = sample(folder,'color',tex).astype(float)
    if folder.name == 'liver':
        rough = np.full(len(q),140.)
    else:
        rough = sample(folder,'rm',tex)[:,1].astype(float)
    # Separate the donor's surface relief from its overall proportions.
    # The source contains decorative vessels and cut ends, already independent
    # structures in the simulator. Exclude these from the transferred surface.
    r,g,b = rgb.T
    valid = (r > b*1.13) & (r > g*1.09) & (r > 60)
    if folder.name == 'kidneys':
        valid &= (abs(q[:,0])>.27) & (q[:,2]>-.54)
    if folder.name == 'lungs':
        valid &= (q[:,2]<.61) & (abs(q[:,0])>.085)
    if folder.name == 'heart':
        valid &= q[:,2]<.52
    if folder.name == 'liver':
        valid &= (q[:,2]<.66) & (g < 105) & (r>78)
    q, rgb, rough = q[valid],rgb[valid],rough[valid]
    if not len(q):
        raise ValueError(folder)
    print(folder.name,len(q),'samples',np.percentile(rgb,[10,50,90],axis=0))
    return q, rgb, rough


def register(q, target):
    # A broad shape match in the glTF anatomical frame, with local
    # corrections shared by nearby surface points. Never drag target vertices
    # to a different lobe or across a chamber.
    low, high = np.percentile(q,[.5,99.5],axis=0)
    q = (q-low)/(high-low)*np.ptp(target,axis=0)+target.min(0)
    tree = cKDTree(target)
    for width in [1.4,.7]:
        key = np.unique(np.floor(q/width).astype(int),axis=0)
        centers = (key+.5)*width
        _, ids = tree.query(centers,k=10)
        delta = (target[ids].mean(1)-centers)*.6
        # Trilinear interpolation avoids discontinuities at grid boundaries.
        from scipy.ndimage import map_coordinates
        shape = np.ptp(key,axis=0)+3
        grid = np.indices(shape).reshape(3,-1).T + key.min(0)-1
        closest = cKDTree(key).query(grid)[1]
        at = (q/width-key.min(0)+.5).T
        q += np.stack([map_coordinates(v[closest].reshape(shape),at,order=1) for v in delta.T],1)
    return q


def bake(shell, samples, rounds):
    vertices, faces = shell
    for _ in range(rounds):
        vertices, faces = trimesh.remesh.subdivide(vertices,faces)
    raw = vertices.copy()
    mesh = trimesh.Trimesh(vertices,faces,process=False)
    normal = mesh.vertex_normals
    tree, colors, roughness = samples
    distance, ids = tree.query(vertices,k=12)
    w = 1/(distance+.035)**2
    w /= w.sum(1,keepdims=True)
    color = np.einsum('ij,ijk->ik',w,colors[ids])
    rough = (w*roughness[ids]).sum(1)
    projected = np.einsum('ij,ijk->ik',w,tree.data[ids])
    # Transfer the short wavelength part of the registered donor geometry,
    # preserving each fitted surface's existing envelope and connectivity.
    i,j = mesh.edges.T
    links = csr_matrix((np.ones(len(i)),(i,j)),shape=(len(vertices),)*2)
    links = links + links.T
    links = links.multiply(1/np.maximum(links.sum(1),1)).tocsr()
    residual = np.sum((projected-vertices)*normal,axis=1)
    residual = links @ np.clip(residual,-.24,.24)
    broad = residual.copy()
    for _ in range(7):
        broad = links @ broad
    relief = .018*np.tanh((residual-broad)/.065)
    # Limit inward relief on narrow triangles and keep the original seams.
    edge = np.full(len(vertices),np.inf)
    np.minimum.at(edge,i,np.linalg.norm(vertices[i]-vertices[j],axis=1))
    inward = np.minimum(.019-relief,.12*edge)
    vertices = raw - normal*inward[:,None]
    color = .65*color+.35*(links@color)
    rgba = np.clip(np.column_stack([color,rough]),0,255).round().astype('u1')
    print('  vertices',len(vertices),'triangles',len(faces),'max shift mm', round(inward.max()*10,3))
    return vertices,faces,rgba


def build(name, folder, parts):
    xyz, rgb, rough = donor(folder/name)
    names = SHELLS[name]
    chunks, meta = [], []
    groups = [names] if name not in ('lungs','kidneys') else [names[:len(names)-len(names)//2],names[len(names)-len(names)//2:]]
    for side, titles in enumerate(groups):
        valid = np.ones(len(xyz),bool) if len(groups)==1 else (xyz[:,0]>0)==bool(side)
        target = np.vstack([parts[t][0] for t in titles])
        samples = cKDTree(register(xyz[valid],target)),rgb[valid],rough[valid]
        for title in titles:
            v, f, rgba = bake(parts[title],samples,2)
            low = v.min(0)
            scale = np.ptp(v,axis=0).max()/65535
            if len(v)>65535:
                raise ValueError(title)
            meta.append([title,len(v),f.size,low.tolist(),scale])
            chunks.extend([np.rint((v-low)/scale).astype('<u2').tobytes(),f.astype('<u2').tobytes(),rgba.tobytes()])
            if name == 'heart':
                branches = np.vstack([p for p,_ in segmented('vessels').values()])
                gap = cKDTree(branches).query(v)[0]
                chunks.append(np.minimum(gap,2).astype('<f4').tobytes())
    header = json.dumps(meta).encode()
    header += b' ' * (-len(header)%4)
    payload = len(header).to_bytes(4,'little')+header+b''.join(chunks)
    (OUT/(name+'-detail.bin')).write_bytes(gzip.compress(payload,6,mtime=0))


if __name__=='__main__':
    parts = segmented()
    for name in sys.argv[2:] or SHELLS:
        build(name,Path(sys.argv[1]),parts)
