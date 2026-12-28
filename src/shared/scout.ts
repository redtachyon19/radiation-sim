import { AIR, MATERIALS, linearAttenuationKev } from '../body/model/materials.ts';
import { BODY, PLACEHOLDER_LIMBS, buildBody } from '../body/model/phantom.ts';
import { voxelize } from '../body/model/voxels.ts';
import { bitmap } from './Canvas.tsx';

const D = 0.4;
let image: OffscreenCanvas | null = null;

export function scoutImage(): OffscreenCanvas {
  if (image) return image;
  const grid = { nx: 110, ny: 70, nz: Math.round(BODY.top / D), d: D, x0: -22, y0: -14, z0: 0 };
  const { material } = voxelize(buildBody(), grid);
  const mu = MATERIALS.map((m, i) => (i === AIR ? 0 : linearAttenuationKev(m, 70) * D));
  image = bitmap(grid.nx, grid.nz, (data) => {
    for (let k = 0; k < grid.nz; k++) for (let i = 0; i < grid.nx; i++) {
      let line = 0;
      for (let j = 0; j < grid.ny; j++) line += mu[material[i + grid.nx * (j + grid.ny * k)]];
      const p = ((grid.nz - 1 - k) * grid.nx + i) * 4;
      const v = 255 * Math.min(1, (line / 6.4) ** 1.25);
      data[p] = v * 0.86; data[p + 1] = v * 0.95; data[p + 2] = v;
      data[p + 3] = line > 0.05 ? 255 : 0;
    }
  });
  return image;
}

export function limbOutlines(): { x: number; z: number }[][] {
  return PLACEHOLDER_LIMBS.map(({ slicer }) => {
    const right: { x: number; z: number }[] = [];
    const left: { x: number; z: number }[] = [];
    for (let i = 0; i <= 60; i++) {
      const z = slicer.zMin + ((slicer.zMax - slicer.zMin) * (i + 0.02)) / 60.04;
      const s = slicer.section(z);
      if (s) { right.push({ x: s.cx + s.a, z }); left.unshift({ x: s.cx - s.a, z }); }
    }
    return [...right, ...left];
  });
}
