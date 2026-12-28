import { OUTSIDE, type Patient } from '../body/model/anatomy.ts';
import { MATERIALS, WATER, linearAttenuationKev } from '../body/model/materials.ts';
import { voxelize, type Grid, type Volume } from '../body/model/voxels.ts';
import { bitmap } from './Canvas.tsx';

export type PlaneName = 'axial' | 'coronal' | 'sagittal';
export interface Plane { name: PlaneName; width: number; height: number; d: number; left: number; top: number; material: Uint8Array; organ: Uint8Array }

export const PLANE_AXES = { axial: [0, 1, 2], coronal: [0, 2, 1], sagittal: [1, 2, 0] } as const;

const DISPLAY_KEV = 65;
const water = linearAttenuationKev(WATER, DISPLAY_KEV);
export const DISPLAY_HU = MATERIALS.map((m) => 1000 * (linearAttenuationKev(m, DISPLAY_KEV) / water - 1));

export function cutPlane(source: Patient | Volume, box: Grid, name: PlaneName, at: number, d = 0.1): Plane {
  const size = [box.nx * box.d, box.ny * box.d, box.nz * box.d];
  const start = [box.x0, box.y0, box.z0];
  const [a, b, c] = PLANE_AXES[name];
  const width = Math.round(size[a] / d);
  const height = Math.round(size[b] / d);
  const vertical = b === 2;
  let material: Uint8Array;
  let organ: Uint8Array;
  if ('anatomy' in source) {
    const n = [1, 1, 1];
    n[a] = width; n[b] = height;
    const o = [...start];
    o[c] = at - d / 2;
    ({ material, organ } = voxelize(source, { nx: n[0], ny: n[1], nz: n[2], d, x0: o[0], y0: o[1], z0: o[2] }));
  } else {
    const g = source.grid;
    const stride = [1, g.nx, g.nx * g.ny];
    const count = [g.nx, g.ny, g.nz];
    const pick = (x: number, axis: number) => Math.max(0, Math.min(count[axis] - 1, Math.floor((x - start[axis]) / g.d))) * stride[axis];
    material = new Uint8Array(width * height);
    organ = new Uint8Array(width * height);
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      const v = pick(start[a] + (i + 0.5) * d, a) + pick(start[b] + (j + 0.5) * d, b) + pick(at, c);
      material[j * width + i] = source.material[v];
      organ[j * width + i] = source.organ[v];
    }
  }
  if (vertical) {
    [material, organ] = [material, organ].map((m) => {
      const out = new Uint8Array(m.length);
      for (let j = 0; j < height; j++) out.set(m.subarray(j * width, (j + 1) * width), (height - 1 - j) * width);
      return out;
    });
  }
  return { name, width, height, d, left: start[a], top: vertical ? start[b] + size[b] : start[b], material, organ };
}

export function anatomyImage(plane: Plane, center = 40, range = 500): OffscreenCanvas {
  const shade = DISPLAY_HU.map((h) => 255 * Math.max(0, Math.min(1, (h - center) / range + 0.5)));
  return bitmap(plane.width, plane.height, (data) => {
    plane.material.forEach((m, i) => { data.fill(plane.organ[i] === OUTSIDE ? 0 : Math.max(shade[m], 14), i * 4, i * 4 + 3); data[i * 4 + 3] = plane.organ[i] === OUTSIDE ? 0 : 255; });
  });
}
