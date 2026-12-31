"""Build the second CT grid without replacing the base body's fitted mesh or cache."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def reference_depth(folder):
    # The unfitted internal paths were drawn against the baseline skin. Fit them
    # in that coordinate system before the second build applies its own pose.
    import numpy as np
    import place
    field, slope = place.depth(False, False)
    np.save(folder / 'reference.npy', field)
    np.save(folder / 'slope.npy', slope)


def build(target):
    # Geometry modules resolve their data and intermediate files relative to
    # __file__. Share input libraries but give each build its own output paths.
    cache = target / '.cache'
    male = cache / 'body/male'
    male.mkdir(parents=True)
    for name in ('BodyParts3D-main', 'MakeHuman', 'Jason', 'body/fit.npz', 'mpfb2-source', 'makehuman-source'):
        (cache / name).symlink_to(ROOT / '.cache' / name)
    output = target / 'src/body/data/male'
    output.mkdir(parents=True)
    (target / 'src/body/model').symlink_to(ROOT / 'src/body/model')
    code = target / 'scripts/body'
    code.mkdir(parents=True)
    for source in (ROOT / 'scripts/body').iterdir():
        if source.suffix in ('.py', '.json'):
            shutil.copyfile(source, code / source.name)

    reference_depth(male)
    env = dict(os.environ, SEX='male', PELVIS_STATE='erect', PYTHONUNBUFFERED='1', NUMBA_CACHE_DIR=str(cache / 'numba'))
    stages = (['jason.py', 'wrap'], ['brawn.py'], ['solids.py'], ['tissues.py'],
              ['export.py', 'grid'], ['-c', 'import pelvis; pelvis.tissues()'])
    for args in stages:
        print('Erect CT grid', *args, flush=True)
        subprocess.run([sys.executable, *args], env=env, cwd=code, check=True)
    return output / 'tissues.bin'


if __name__ == '__main__':
    os.environ.update(SEX='male', PELVIS_STATE='flaccid')
    with tempfile.TemporaryDirectory(dir=ROOT / '.cache') as directory:
        grid = build(Path(directory))
        grid.replace(ROOT / 'src/body/data/male/tissues-erect.bin')
