"""Superficial vein paths traced on the male groin relief map."""
import gzip
import json
import numpy as np
from scipy.interpolate import CubicSpline

TITLE = 'Penile superficial dorsal veins'
SOURCE = 'Deep dorsal vein of penis'
# Coordinates on a 640 x 620 diagnostic ridge chart. The first knot
# of each tributary is also a knot of its parent.
PATHS = [
    (.70, [(244,562),(250,531),(243,488),(260,422),(249,401),(240,357),(246,330),(237,296)]),
    (.59, [(260,422),(287,424),(299,418),(288,401),(282,349),(292,294),(291,260),(301,218),(299,185)]),
    (.50, [(292,294),(318,308),(352,316),(376,335),(399,348),(407,412),(396,472),(390,493)]),
    (.45, [(291,260),(278,244),(243,220),(245,181)]),
    (.41, [(301,218),(321,205),(348,173)]),
    (.34, [(249,401),(227,395),(206,383),(177,333),(149,310),(123,337)]),
    (.35, [(352,316),(345,295),(351,260),(386,250),(397,232),(392,204)]),
    (.33, [(206,383),(208,321),(190,274),(198,226),(201,171)]),
]


def cross(a,b):
    return a[...,0]*b[...,1]-a[...,1]*b[...,0]


def anchors(uv, faces):
    a,b,c = (uv[faces]*2048).transpose(1,0,2)
    den = cross(b-a,c-a)
    den[abs(den)<1e-7] = np.nan
    for radius, knots in PATHS:
        t = np.r_[0,np.cumsum(np.linalg.norm(np.diff(knots,axis=0),axis=1))]
        times = np.concatenate([np.linspace(x,y,int(np.ceil((y-x)/7)),endpoint=False)
                                for x,y in zip(t,t[1:])] + [[t[-1]]])
        samples = CubicSpline(t,knots,bc_type='natural')(times)
        ids, weights = [], []
        for point in samples*[1024/640,-990/620]+[512,1550]:
            u = cross(point-a,c-a)/den
            v = cross(b-a,point-a)/den
            score = np.minimum(np.minimum(u,v),1-u-v)
            i = np.nanargmax(score)
            if score[i] < -1e-5:
                raise ValueError(('Outside shaft UV island',point))
            ids.append(faces[i])
            weights.append([1-u[i]-v[i],u[i],v[i]])
        yield radius,np.array(ids),np.array(weights)


def unit(x):
    return x/np.maximum(np.linalg.norm(x,axis=-1,keepdims=True),1e-10)


def mesh(skin, faces, paths, root):
    a,b,c = skin[faces].transpose(1,0,2)
    normals = np.zeros_like(skin)
    np.add.at(normals, faces, np.cross(b-a,c-a)[:,None])
    normals = unit(normals)
    vertices, triangles = [], []
    for index,(radius,ids,w) in enumerate(paths):
        normal = unit((normals[ids]*w[:,:,None]).sum(1))
        # The narrowest measured skin-to-corpus gap is 0.86 mm.
        line = (skin[ids]*w[:,:,None]).sum(1)-0.61*normal
        if index == 0:
            # Route around the corpus to the proximal dorsal junction.
            t = np.arange(18)[:,None]/18
            control = root+[4,-2,4]
            end = line[0]-unit(line[1]-line[0])*2.5
            curve = ((1-t)**3*root+3*t*(1-t)**2*control+
                     3*t*t*(1-t)*end+t**3*line[0])
            line = np.vstack([curve,line])
            normal = np.vstack([np.tile(normal[0],(len(t),1)),normal])
        tangent = unit(np.gradient(line,axis=0))
        axis = unit(np.cross(normal,tangent))
        angle = np.arange(6)[:,None]*np.pi/3
        # Flatten the cross section along the skin normal.
        radial = axis[:,None]*np.cos(angle)+np.cross(tangent,axis)[:,None]*np.sin(angle)*.40
        rings = line[:,None]+radial*np.linspace(radius,.15,len(line))[:,None,None]
        start = sum(map(len,vertices))
        vertices.extend([rings.reshape(-1,3),line[[0,-1]]])
        r = np.arange(rings.size//3).reshape(-1,6)+start
        s = np.roll(r,-1,axis=1)
        cap = r[-1,-1]+1
        triangles.extend([np.stack(t,axis=-1).reshape(-1,3) for t in [
            (s[:-1],r[1:],r[:-1]),(s[1:],r[1:],s[:-1]),
            (np.full(6,cap),s[0],r[0]),(r[-1],s[-1],np.full(6,cap+1))]])
    return np.vstack(vertices)/10,np.vstack(triangles)


def append(out, skin, faces, uv, motion, trunk):
    parent,tri,delta = trunk
    paths = list(anchors(uv,faces))
    junction = tri[np.linalg.norm(parent[tri].mean(1)*10-[.14,-110,882.15],axis=1).argmin()]
    base,f = mesh(skin*10,faces,paths,parent[junction].mean(0)*10)
    poses = [mesh((skin+d)*10,faces,paths,(parent[junction]+move[junction]).mean(0)*10)[0]
             for d,move in zip(motion,delta)]
    file = out/'vessels.bin'
    raw = gzip.decompress(file.read_bytes())
    offset = 4+int.from_bytes(raw[:4],'little')
    h = json.loads(raw[4:offset])
    v,i = h['vertices'],h['indices']
    split = offset+6*v
    if h['parts'][-1][1] == TITLE:
        _,_,v,_,i,_ = h['parts'].pop()
    number = len(h['parts'])
    q = np.rint((base-h['origin'])/h['scale'])
    # Expand anterior coverage by whole quantization steps, keeping
    # the decoded positions of all existing vessels unchanged.
    packed = np.frombuffer(raw,'<u2',3*v,offset).reshape(-1,3)
    shift = np.maximum(-q.min(0),0)
    assert (packed.max(0)+shift).max() <= 65535
    h['origin'] = (h['origin']-shift*h['scale']).tolist()
    q += shift
    assert q.min()>=0 and q.max()<=65535 and len(q)<65536
    h['parts'].append(['veins',TITLE,v,len(q),i,f.size])
    h.update(vertices=v+len(q),indices=i+f.size)
    meta = json.dumps(h).encode()
    meta += b' '*(-len(meta)%4)
    file.write_bytes(gzip.compress(len(meta).to_bytes(4,'little')+meta+
        (packed+shift).astype('<u2').tobytes()+q.astype('<u2').tobytes()+raw[split:split+2*i]+f.astype('<u2').tobytes(),mtime=0))
    return 'vessels',number,np.arange(len(q)),np.stack(poses)-base,None
