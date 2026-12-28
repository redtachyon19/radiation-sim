import json
from pathlib import Path

import numpy as np
from scipy.interpolate import RegularGridInterpolator
from skimage.transform import iradon

ROOT = Path(__file__).resolve().parents[2]
cache = ROOT / '.cache/ct'
g = json.loads((cache / 'geometry.json').read_text())
views, count, size, D = g['views'], g['detectors'], g['size'], g['sourceDistance']
fan = np.fromfile(cache / 'sinogram.f32', np.float32).reshape(views, count)
ours = np.fromfile(cache / 'image.f32', np.float32).reshape(size, size)
truth = np.fromfile(cache / 'truth.f32', np.float32).reshape(size, size)

u = (np.arange(count) - (count - 1) / 2) * g['pitch']
beta = 2 * np.pi * np.arange(views + 1) / views
sample = RegularGridInterpolator((beta, u), np.vstack([fan, fan[:1]]), bounds_error=False, fill_value=0)
pixel = g['fieldOfView'] / size
fine = 3 * size
step = g['fieldOfView'] / fine
s = (np.arange(fine) - fine // 2) * step
theta = np.arange(0, 180, 0.25)
parallel = np.empty((fine, len(theta)))
for k, t in enumerate(np.deg2rad(theta)):
    gamma = np.arcsin(s / D)
    parallel[:, k] = sample(np.column_stack([(t + gamma) % (2 * np.pi), D * np.tan(gamma)]))
other = iradon(parallel, theta=theta, filter_name='shepp-logan', circle=True) / step

y, x = np.mgrid[:size, :size]
center = (size - 1) / 2
axis = (np.arange(size) + 0.5 - size / 2) * pixel
at = RegularGridInterpolator((s, s), other, bounds_error=False, fill_value=0)
offsets = (np.arange(3) - 1) * step
other = np.mean([at(np.stack(np.meshgrid(-(axis + dy), axis + dx, indexing='ij'), -1))
                 for dy in offsets for dx in offsets], axis=0)
water = 0.193
inside = np.hypot(x - center, y - center) * pixel < 21
flat = np.zeros_like(inside)
flat[3:-3, 3:-3] = True
for dy, dx in ((0, 3), (0, -3), (3, 0), (-3, 0), (2, 2), (-2, -2), (2, -2), (-2, 2)):
    flat &= np.abs(np.roll(truth, (dy, dx), (0, 1)) - truth) < 1
region = inside & flat & (truth > -300) & (truth < 300)
difference = 1000 * (ours - other)[region] / water
out = dict(reference='scikit-image iradon after independent fan-to-parallel rebinning', pixels=int(region.sum()),
           meanDifferenceHu=round(float(difference.mean()), 2), rmsDifferenceHu=round(float(np.sqrt(np.mean(difference ** 2))), 2))
(ROOT / 'results').mkdir(exist_ok=True)
(ROOT / 'results/ct-reference.json').write_text(json.dumps(out, indent=1) + '\n')
print(out)
