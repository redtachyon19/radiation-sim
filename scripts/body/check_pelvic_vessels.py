"""Check the actual packed male layer through all nine pose samples."""
import gzip
import json
import numpy as np
from scipy.spatial import cKDTree
from pelvic_vessels import BOWEL, Grid, MOVING, OUT, jobs, pieces, tissue
from check_perfusion import tubes
from presets import layer
from shaft_veins import anchors, TITLE, SOURCE


def poses(wanted='vessels'):
    raw = gzip.decompress((OUT/'presets.bin').read_bytes())
    pos = 4+int.from_bytes(raw[:4], 'little')
    meta = json.loads(raw[4:pos])
    steps = meta['steps']
    changes = {}
    for layer, index, count, normal in meta['parts']:
        ids = np.frombuffer(raw, '<u2', count, pos)
        pos += 2*count
        delta = np.frombuffer(raw, '<i2', count*steps*3, pos).reshape(steps,count,3)
        pos += delta.nbytes*(1+normal)
        if layer == wanted:
            changes[index] = (ids,delta*meta['scale'])
    base = pieces(wanted)
    for step in range(steps):
        meshes = {}
        for index, (_,name,p,f) in enumerate(base):
            q = p.copy()
            if index in changes:
                ids,delta = changes[index]
                q[ids] += delta[step]
            elif name.startswith(MOVING):
                raise AssertionError('Missing pose data for '+name)
            meshes[index if wanted == "skin" else name] = (10*q, f)
        yield step,steps,meshes


def clearance(points, triangles):
    """Signed distance to nearby mesh faces, positive on the outward side."""
    from trimesh.triangles import closest_point
    count = 24
    tree = cKDTree(triangles.mean(1))
    near = triangles[tree.query(points,k=count)[1]]
    closest = closest_point(near.reshape(-1,3,3), np.repeat(points,count,axis=0))
    diff = points[:,None]-closest.reshape(-1,count,3)
    distances = np.linalg.norm(diff,axis=2)
    pick = np.arange(len(points)),distances.argmin(1)
    a,b,c = near[pick].transpose(1,0,2)
    side = np.sign((diff[pick]*np.cross(b-a,c-a)).sum(1))
    return side*distances[pick]


def check():
    parts,_,_,uv,_ = layer('skin')
    index = next(i for i,item in enumerate(parts) if item[-1]=='groin')
    a,n = parts[index][2:4]
    paths = None
    for (step,steps,meshes), (_,_,organs), (_,_,skin) in zip(poses(),poses('organs'),poses('skin')):
        surface,tri = skin[index]
        if paths is None:
            paths = list(anchors(uv[a:a+n],tri))
        verts,faces = meshes[TITLE]
        lines = list(tubes(verts[faces]))
        assert len(lines)==len(paths)
        for line,(_,ids,w) in zip(lines,paths):
            target = (surface[ids]*w[:,:,None]).sum(1)
            depth = np.linalg.norm(line[-len(ids):]-target,axis=1)
            assert np.max(abs(depth-.61)) < .08, (step,depth.min(),depth.max())
        samples = np.vstack([verts, verts[faces].mean(1)])
        cover = -clearance(samples, surface[tri]).max()
        corpus, cf = organs['Corpus cavernosum of penis']
        gap = clearance(samples, corpus[cf]).min()
        assert min(cover,gap) > .1, (step,cover,gap)
        urethra, faces = organs['Urethra']
        local = Grid(True)
        local.low = urethra.min(0)-3
        local.step = .35
        local.shape = tuple(np.ceil((urethra.max(0)+3-local.low)/local.step).astype(int))
        excluded = local.mask(urethra[faces]).astype(np.float32)
        spongy,sf = organs['Corpus spongiosum of penis']
        assert local.sample(local.mask(spongy[sf]).astype(np.float32),samples).max() <= .55
        outside = []
        if step in (0,steps-1):
            cells,low,spacing,labels = tissue('tissues-erect' if step else 'tissues')
            body = np.array([label is not None for label in labels])[cells]
        gaps = []
        total = 0
        for _,title,target,artery,vein,_ in [*jobs(), (None,TITLE.removesuffix(' veins'),None,None,SOURCE,None)]:
            for kind, source in [('arteries',artery),('veins',vein)]:
                if source is None:
                    continue
                name = title+' '+kind
                p,f = meshes[name]
                if name.startswith(MOVING):
                    assert local.sample(excluded,p).max() <= .55, (step,name,'urethra')
                parent,faces = meshes[source]
                roots = cKDTree(parent[faces].mean(1))
                if step in (0,steps-1):
                    idx = np.floor((p-low)/spacing).astype(int)
                    assert ((idx>=0)&(idx<cells.shape)).all(),name
                    # CT voxels are coarser than the superficial gap. Require
                    # adjacent tissue as well as the direct skin test above.
                    empty = ~body[tuple(idx.T)]
                    if name == TITLE and empty.any():
                        near = idx[empty,None,:]+np.vstack([np.eye(3,dtype=int),-np.eye(3,dtype=int)])
                        empty[empty] = ~body[tuple(near.transpose(2,0,1))].any(1)
                    missing = int(empty.sum())
                    if missing:
                        outside.append((name,missing,len(idx)))
                previous = []
                for line in tubes(p[f]):
                    distance = roots.query(line[0])[0]
                    if previous:
                        a = np.vstack([q[:-1] for q in previous])
                        d = np.vstack([np.diff(q,axis=0) for q in previous])
                        t = np.clip(((line[0]-a)*d).sum(1)/(d*d).sum(1),0,1)
                        distance = min(distance,np.linalg.norm(a+t[:,None]*d-line[0],axis=1).min())
                    previous.append(line)
                    total += 1
                    if distance > .18:
                        gaps.append((name,round(float(distance),3)))
                if target in BOWEL:
                    organ,tri = organs[target]
                    tips = np.array([line[-1] for line in previous])
                    tip_gap = np.abs(clearance(tips,organ[tri])).max()
                    assert tip_gap < .06, (name,tip_gap)
        assert total and not gaps and not outside, (step,gaps,outside)
        print('Pose',step, total,'attached branches, urethra clear', round(cover,3), round(gap,3))


if __name__ == '__main__':
    check()
