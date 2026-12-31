"""Distal branches for the cropped male 3D model. Work in fitted millimetres.

Use separate grids for the pelvic walls and the moving erectile tissues.
The existing pudendal and dorsal trunks keep their indices and CT registration.
"""
import os
os.environ.setdefault("SEX", "male")

import gzip
import json
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree, ConvexHull
from skimage.graph import MCP_Geometric

from parts import weld
from solids import crossings
from ways import sweep, resample

OUT = Path(__file__).resolve().parents[2] / 'src/body/data/male'
MOVING = 'Penile '
STATIC = 'Pelvic '


def pieces(layer):
    from presets import layer as read
    parts, points, faces, *_ = read(layer)
    return [(o, n, points[i:i+m], faces[j//3:(j+k)//3]) for o,n,i,m,j,k,*_ in parts]


def tissue(file='tissues'):
    raw = gzip.decompress((OUT / (file+'.bin')).read_bytes())
    a = 4 + int.from_bytes(raw[:4], 'little')
    meta = json.loads(raw[4:a])
    nx, ny, nz = meta['size']
    cells = np.empty((nz, ny*nx), np.uint8)
    for z in range(nz):
        i = a + meta['offsets'][z]
        pos = 0
        while pos < nx*ny:
            label, length, shift = raw[i], 0, 0
            i += 1
            while True:
                length |= (raw[i] & 127) << shift
                i += 1
                if raw[i-1] < 128:
                    break
                shift += 7
            cells[z, pos:pos+length] = label
            pos += length
    return (cells.reshape(nz,ny,nx).T, np.array(meta['origin'])*10,
            np.array(meta['step'])*10, np.array([l[0] for l in meta['labels']]))


def jobs():
    for side, sign in [('Left',1), ('Right',-1)]:
        for source, name, count in [
            ('internal iliac','gluteus maximus',13), ('internal iliac','gluteus medius',8),
            ('internal iliac','obturator internus',5), ('internal iliac','adductor brevis',5),
            ('external iliac','adductor longus',6), ('external iliac','rectus femoris',6),
            ('external iliac','rectus abdominis',6), ('internal iliac','seminal vesicle',4),
            ('internal iliac','urinary bladder',7), ('internal iliac','rectum',6),
            ('internal pudendal','prostate',6)]:
            target = name.capitalize() if name in ('urinary bladder','rectum','prostate') else side+' '+name
            yield sign, STATIC+side.lower()+' '+name, target, side+' '+source+' artery', side+' '+source+' vein', count
        for label, target, supply, count in [
            ('cavernosal','Corpus cavernosum of penis','deep',18),
            ('spongiosal','Corpus spongiosum of penis','deep',10),
            ('glanular','Glans penis','dorsal',10)]:
            yield sign, MOVING+side.lower()+' '+label, target, side+' '+supply+' artery of penis', 'Deep dorsal vein of penis', count


    # The male crop ends below the origins of the superior mesenteric
    # vessels and the portal confluence. Follow those trunks to the cut.
    for sign, label, target, count in [
        (0,'jejunum','Jejunum',45), (0,'ileum','Ileum',45),
        (-1,'right colon','Colon',27), (1,'left colon','Colon',27),
        (0,'appendix','Appendix',5)]:
        artery = 'Inferior mesenteric artery' if sign==1 else STATIC+'superior mesenteric artery'
        vein = STATIC+('inferior' if sign==1 else 'superior')+' mesenteric vein'
        yield sign, STATIC+label, target, artery, vein, count


BOWEL = {'Jejunum','Ileum','Colon','Appendix'}


def mesenteric_trunks():
    from scipy.interpolate import CubicSpline
    # Millimetres in the male fit, in the space anterior to the iliacs.
    for kind,name,radius,knots in [
        ('arteries','superior mesenteric artery',2.6,
         [[0,-69,1090],[-1,-66,1060],[-7,-63,1032],[-22,-61,1007],[-40,-59,990]]),
        ('veins','superior mesenteric vein',3.2,
         [[-8,-69,1090],[-9,-66,1060],[-14,-63,1032],[-28,-60,1007],[-45,-57,995]]),
        ('veins','inferior mesenteric vein',2.,
         [[28,-51,1090],[31,-46,1056],[43,-37,1020],[50,-28,993],[42,-21,975]])]:
        curve = CubicSpline(np.arange(len(knots)),knots)(np.linspace(0,len(knots)-1,64))
        p,f = weld(sweep(curve,[radius,.76*radius,.65],around=8,step=1.6)[:,::-1])
        yield kind,STATIC+name,p/10,f


class Grid:
    def __init__(self, moving):
        self.moving = moving
        if moving:
            self.low = np.array([-36.,-179.,798.])
            self.step = .65
            self.shape = (112, 195, 155)
        else:
            self.low = np.array([-170.,-155.,700.])
            self.step = 2.
            self.shape = (170, 132, 195)
        self.penalty = np.zeros(self.shape, np.float32)

    def mask(self, tri):
        # Open ends at a cut or at a tissue boundary must not turn into
        # occupied rays extending to the edge of the grid.
        votes = np.zeros(self.shape, np.uint8)
        for axes in [(0,1,2),(2,0,1),(1,2,0)]:
            order = list(axes)
            flips = crossings(np.ascontiguousarray(tri[:,:,order]), self.low[order],
                              np.full(3,self.step), tuple(self.shape[i] for i in axes))
            votes += np.logical_xor.accumulate(flips,axis=1).transpose(np.argsort(order))
        return votes >= 2

    def world(self, cells):
        return self.low + (cells+.5)*self.step

    def at(self, points):
        return np.floor((points-self.low)/self.step).astype(int)

    def sample(self, field, points):
        return ndi.map_coordinates(field, ((points-self.low)/self.step-.5).T, order=1)

    def route(self, target, roots, count, wall=None):
        cells = np.argwhere(target)
        positions = self.world(cells)
        # Seed from actual triangle centres on the named vessel. Prefer
        # entry sites facing the organ and spread them along long trunks.
        idx = self.at(roots)
        good = ((idx>=0)&(idx<self.shape)).all(1)
        roots = roots[good]
        roots = roots[self.sample(self.clearance, roots) > self.step*.8]
        gap = cKDTree(positions).query(roots)[0]
        roots = roots[gap < gap.min() + self.step*4]
        picks = [np.argmin(cKDTree(positions).query(roots)[0])]
        for _ in range(5 if self.moving else 2):
            distance = cKDTree(roots[picks]).query(roots)[0]
            if distance.max() < 6*self.step:
                break
            picks.append(distance.argmax())
        roots = roots[picks]
        idx = self.at(roots)
        lo = np.maximum(0, np.minimum(cells.min(0),idx.min(0))-10)
        hi = np.minimum(self.shape, np.maximum(cells.max(0),idx.max(0))+11)
        box = tuple(map(slice,lo,hi))
        inside = ndi.distance_transform_edt(target[box])
        cost = np.where(inside>0, 1+2/(inside+1), 6.) + self.penalty[box]
        if wall is not None:
            # Approach through mesentery and follow the outer bowel wall.
            # A filled organ mask alone would favour crossing the lumen.
            cost = np.where(target[box],1.,4.) + self.penalty[box]
        cost += 2*np.maximum(0, 3-self.clearance[box]/self.step)
        cost[self.clearance[box] < self.step*.45] = -1
        anchors = {tuple(c-lo):p for c,p in zip(idx,roots) if cost[tuple(c-lo)]>0}
        solver = MCP_Geometric(cost)
        distances,_ = solver.find_costs(list(anchors))
        valid = (inside >= 1.65) & (self.clearance[box] > 1.5*self.step) & np.isfinite(distances)
        if wall is not None:
            valid = target[box] & (self.clearance[box] > 1.5*self.step) & np.isfinite(distances)
        if not valid.any():
            valid = (inside > 0) & (self.clearance[box] > 1.5*self.step) & np.isfinite(distances)
        options = np.argwhere(valid)
        options = options[::max(1,len(options)//4000)]
        world = self.world(options+lo)
        if wall is not None:
            from trimesh.triangles import closest_point
            near = wall[cKDTree(wall.mean(1)).query(world,k=24)[1]]
            points = closest_point(near.reshape(-1,3,3),np.repeat(world,24,axis=0)).reshape(-1,24,3)
            world = points[np.arange(len(world)),np.linalg.norm(points-world[:,None],axis=2).argmin(1)]
        score = cKDTree(roots).query(world)[0]
        lines = []
        for _ in range(min(len(score),count*20)):
            k = score.argmax()
            if score[k]<3*self.step or len(lines)>=count:
                break
            score[k] = 0
            trace = solver.traceback(tuple(options[k]))
            cut = max(i for i,c in enumerate(trace) if tuple(c) in anchors)
            trace = trace[cut:]
            if len(trace)<4:
                continue
            p = self.world(np.array(trace)+lo)
            if wall is not None:
                p[-1] = world[k]
            p[0] = anchors[tuple(trace[0])]
            # Share neighbouring runs even when the voxel paths are offset.
            if lines:
                previous = np.vstack([line[1:-1] for line in lines])
                dist,near = cKDTree(previous).query(p)
                join = np.flatnonzero(dist[:-3] < self.step*3.4)
                if len(join):
                    i = join[-1]
                    p, trace = p[i:], trace[i:]
                    p[0] = previous[near[i]]
            if np.linalg.norm(p[-1]-p[0])<self.step*3:
                continue
            # Odd extension at the junction avoids a kink where a
            # filtered voxel trace meets the exact parent triangle.
            raw = resample(p,self.step)
            pad = min(12,len(raw)-1)
            padded = np.vstack([2*raw[0]-raw[1:pad+1][::-1], raw,
                                2*raw[-1]-raw[-pad-1:-1][::-1]])
            for smooth in (2.6,1.6,1.0):
                curve = ndi.gaussian_filter1d(padded,smooth,axis=0)[pad:-pad]
                curve[[0,-1]] = raw[[0,-1]]
                if self.sample(self.clearance,curve).min() >= .7*self.step:
                    break
            else:
                continue
            edge = np.diff(curve,axis=0)
            edge /= np.maximum(1.e-8,np.linalg.norm(edge,axis=1)[:,None])
            if (edge[1:]*edge[:-1]).sum(1).min()<.82:
                continue
            # Junctions use the final tube ring centres.
            line = resample(curve, self.step*.85)
            lines.append(line)
            for c,j in zip(trace[1:], cKDTree(line).query(p[1:])[1]):
                anchors[tuple(c)] = line[j]
            score = np.minimum(score,cKDTree(line).query(world)[0])
        return lines


def additions(base):
    meshes = {n:p[f]*10 for _,n,p,f in pieces('organs')+pieces('muscles')}
    sources = {n:p[f].mean(1)*10 for _,n,p,f in base}
    fixed, moving = Grid(False), Grid(True)
    cells, corner, step, labels = tissue()
    axes = [np.floor((fixed.low[j]+(np.arange(n)+.5)*fixed.step-corner[j])/step[j]).astype(int)
            for j,n in enumerate(fixed.shape)]
    grid = labels[cells[np.ix_(*axes)]]
    forbidden = np.isin(grid,[None,'skin','spine','pelvis','femurs','csf'])
    fixed.clearance = ndi.distance_transform_edt(~forbidden)*fixed.step
    fixed.penalty[np.isin(grid,['bowel','rectum','bladder','prostate','testes'])] = 6
    # The visible glans is an open surface. Close it only for routing,
    # then trim to the fitted skin and exclude the urethra.
    points = np.unique(meshes['Glans penis'].reshape(-1,3), axis=0)
    meshes['Glans penis'] = points[ConvexHull(points).simplices]
    tissue_union = np.zeros(moving.shape,bool)
    for title in ('Corpus cavernosum of penis','Corpus spongiosum of penis','Glans penis'):
        tissue_union |= moving.mask(meshes[title])
    shaft = ndi.binary_fill_holes(ndi.binary_closing(tissue_union,iterations=3))
    urethra = moving.mask(meshes['Urethra'])
    indexes = [np.floor((moving.low[j]+(np.arange(n)+.5)*moving.step-corner[j])/step[j]).astype(int)
               for j,n in enumerate(moving.shape)]
    within = np.array([l not in (None,'skin') for l in labels])[cells[np.ix_(*[q.clip(0,cells.shape[j]-1) for j,q in enumerate(indexes)])]]
    within[:,indexes[1]<0,:] = False
    moving.clearance = ndi.distance_transform_edt(shaft & within & ~urethra)*moving.step
    for kind,name,p,f in mesenteric_trunks():
        sources[name] = p[f].mean(1)*10
        yield kind,name,p,f
    bowel = Grid(False)
    bowel.clearance = fixed.clearance
    bowel.penalty[np.isin(grid,['bowel','rectum','bladder','prostate','arteries','veins'])] = 10
    walls = {}
    for name in sorted(BOWEL):
        # Sample triangles including their edges even at open crop boundaries.
        tri = meshes[name]
        mask = np.zeros(bowel.shape,bool)
        for i in range(7):
            for j in range(7-i):
                xyz = (tri[:,0]*i+tri[:,1]*j+tri[:,2]*(6-i-j))/6
                indices = bowel.at(xyz)
                mask[tuple(indices.clip(0,np.array(bowel.shape)-1).T)] = True
        walls[name] = mask
    bowel.penalty[np.logical_or.reduce(list(walls.values()))] = 0
    for sign, title, target, artery, vein, count in jobs():
        g = moving if title.startswith(MOVING) else fixed
        wall = target in BOWEL
        if wall:
            g = bowel
            region = walls[target].copy()
        else:
            region = g.mask(meshes[target])
        region[(g.low[0]+(np.arange(g.shape[0])+.5)*g.step)*sign<0] = False
        for kind, source in [('arteries',artery), ('veins',vein)]:
            lines = g.route(region,sources[source],count,meshes[target] if wall else None)
            if not lines:
                raise ValueError((title,source))
            tubes = []
            for line in lines:
                g.penalty[tuple(g.at(line).T)] = 8
                r = np.clip(.17+len(line)*.008,.21,.48)*g.step
                tubes.append(sweep(line,[r,.72*r,.115*g.step],around=6,step=.85*g.step)[:,::-1])
            p,f = weld(np.concatenate(tubes))
            print(title,kind,len(lines),len(p),flush=True)
            yield kind, title+' '+kind, p/10, f


def anchor_motion(points, faces, changes, parent, parent_faces, parent_changes):
    """Follow the exact deformed parent face at each distal branch origin.

    Skin seating is nonlinear, so applying it independently to two meshes
    can pull their shared junction apart. Fade corrections along the stem.
    Arrays here are in app centimetres, including the packed base pose.
    """
    tree = cKDTree(parent[parent_faces].mean(1))
    groups = faces.reshape(-1,6,3)
    start = 0
    stems = []
    for cap in np.where((groups[:,:,0] == groups[:,:1,0]).all(axis=1))[0]:
        center = groups[cap,0,0]
        distance,index = tree.query(points[center])
        if distance < .004:
            corners = parent_faces[index]
            goal = (parent[corners]+parent_changes[:,corners]).mean(1)
        else:
            # The generator builds parents first. A daughter inherits the
            # corrected motion of the segment on which it was placed.
            segments = np.concatenate(stems, axis=1)
            a,b = segments[0].transpose(1,0,2)
            edge = b-a
            u = np.clip(((points[center]-a)*edge).sum(1)/(edge*edge).sum(1),0,1)
            k = np.linalg.norm(a+u[:,None]*edge-points[center],axis=1).argmin()
            goal = (1-u[k])*segments[1:,k,0]+u[k]*segments[1:,k,1]
        rings = groups[start:start+(cap-start)//2,:,2]
        pos = points[rings]+changes[:,rings]
        delta = goal-pos[:,0].mean(1)
        weight = np.clip(1-np.arange(len(rings))/6,0,1)
        weight = weight*weight*(3-2*weight)
        changes[:,rings] += delta[:,None,None,:]*weight[None,:,None,None]
        changes[:,center] = goal-points[center]
        end = groups[cap+1,0,2]
        base = np.vstack([points[rings].mean(1),points[end]])
        shifts = np.concatenate([changes[:,rings].mean(2),changes[:,end,None,:]],axis=1)
        lines = np.concatenate([base[None],base+shifts])
        stems.append(np.stack([lines[:,:-1],lines[:,1:]],axis=2))
        start = cap+2


if __name__ == '__main__':
    from pelvis import write
    base = [p for p in pieces('vessels') if not p[1].startswith((STATIC,MOVING))]
    write('vessels',base+list(additions(base)),False,False)
