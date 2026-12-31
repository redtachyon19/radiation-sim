"""Builds the parts that no source has, after everything else is in place: extra.py [throat net joints lymph inner]"""
import os
import sys
from functools import lru_cache
from multiprocessing import get_context

os.environ.setdefault('VECLIB_MAXIMUM_THREADS', '1')

import numpy as np

from parts import CACHE

FOLDER = CACHE / 'extra'
GROUPS = ('throat', 'net', 'joints', 'lymph', 'inner')
LATE = ('lymph', 'inner')


@lru_cache
def saved(group):
    file = FOLDER / f'{group}.npz'
    if not file.exists():
        return []
    kept = np.load(file)
    edges = np.concatenate([[0], np.cumsum(kept['counts'])])
    return [(k, t, kept['corners'][a:b].astype(np.float64)) for k, t, a, b in zip(kept['kinds'].tolist(), kept['titles'].tolist(), edges[:-1], edges[1:])]


def listed():
    return [(f'extra-{group}-{i}', title.lower(), kind) for group in GROUPS for i, (kind, title, _) in enumerate(saved(group))]


@lru_cache
def renal_fields():
    """Female segmented kidneys in the same millimetre frame as the extra paths."""
    import pickle
    from scipy import ndimage as ndi
    from solids import LOW, STEP
    from tissues import unpack
    fields = []
    for part in pickle.loads((CACHE/'solids.pkl').read_bytes()):
        if part[1] not in ('left kidney', 'right kidney'):
            continue
        mask = np.pad(unpack(part)[3], 12)
        at = LOW + (np.array(part[3])-12+.5)*STEP
        edt = lambda m: ndi.distance_transform_edt(m, sampling=STEP)
        depth = edt(~mask) - edt(mask)
        normal = np.stack(np.gradient(ndi.gaussian_filter(depth, 2.5/STEP), *STEP))
        fields.append((at, STEP, ndi.gaussian_filter(depth,.8/STEP), normal))
    return fields


def clear_kidneys(corners):
    # Extra branches are fitted after the main anatomy. The renal artery,
    # vein, pelvis and ureter are primary parts and keep their attachments.
    from scipy import ndimage as ndi
    if corners[:,:,2].max() < 970 or corners[:,:,2].min() > 1120:
        return corners
    points, ids = np.unique(corners.reshape(-1,3),axis=0,return_inverse=True)
    from scipy.spatial import cKDTree
    for at, step, depth, normal in renal_fields():
        for _ in range(10):
            xyz = ((points-at)/step).T
            gap = ndi.map_coordinates(depth,xyz,order=1,cval=100)
            near = gap < 4
            if not near.any() or gap.min() > 1.5:
                break
            direction = np.stack([ndi.map_coordinates(d,xyz[:,near],order=1) for d in normal],1)
            direction /= np.maximum(.1,np.linalg.norm(direction,axis=1,keepdims=True))
            amount = np.minimum(2.5, (4-gap[near])*.6)
            # Carry the opposite tube wall along with the near one. The
            # displacement fades along the path over several vessel diameters.
            at_risk = points[near]
            # Sample the deepest contacts first so an entire cross section
            # receives one translation instead of flattening against the wall.
            anchors = []
            for index in gap[near].argsort():
                if not anchors or np.linalg.norm(at_risk[anchors]-at_risk[index],axis=1).min() > 4:
                    anchors.append(index)
            distance, index = cKDTree(at_risk[anchors]).query(points,k=len(anchors))
            weights = np.exp(-np.square(distance.reshape(len(points),-1)/10))
            shift = (direction*amount[:,None])[anchors]
            vectors = shift[index.reshape(len(points),-1)]
            move = np.einsum('ij,ijk->ik', weights,vectors)
            points += move/(.25+weights.sum(1,keepdims=True))
    return points[ids.ravel()].reshape(corners.shape)


def corners(key):
    _, group, i = key.split('-')
    kind, title, mesh = saved(group)[int(i)]
    if len(mesh) and (kind in ('arteries','veins','ducts') or 'sympathetic trunk' in title.lower()):
        return clear_kidneys(mesh)
    return mesh


def make(job):
    group, name, args = job
    module = __import__(group)
    return getattr(module, name)(*args)


def build(groups=GROUPS):
    # These go beside the vessels, so those have to be there first.
    for stage in ([g for g in groups if g not in LATE], [g for g in groups if g in LATE]):
        if stage:
            build_stage(stage)


def build_stage(groups):
    import ways
    ways.ground()
    FOLDER.mkdir(exist_ok=True)
    jobs = []
    for group in groups:
        module = __import__(group)
        jobs += [(group, f.__name__, args) for f, args in ((p, ()) if callable(p) else p for p in module.PARTS)]
    with get_context('fork').Pool(5) as pool:
        made = pool.map(make, jobs, chunksize=1)
    for group in groups:
        parts = [p for (g, _, _), found in zip(jobs, made) if g == group for p in found]
        np.savez(FOLDER / f'{group}.npz', kinds=np.array([p[0] for p in parts]), titles=np.array([p[1] for p in parts]),
                 counts=np.array([len(p[2]) for p in parts]), corners=np.concatenate([p[2] for p in parts]).astype(np.float32))
        print(group, len(parts), 'parts', sum(len(p[2]) for p in parts), 'triangles')
    saved.cache_clear()


if __name__ == '__main__':
    build(sys.argv[1:] or GROUPS)
