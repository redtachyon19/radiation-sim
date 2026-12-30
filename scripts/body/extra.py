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


def corners(key):
    _, group, i = key.split('-')
    return saved(group)[int(i)][2]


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
