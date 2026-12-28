import { AIR, materialIndex } from './materials.ts';
import { organIndex } from './organs.ts';
import { contains, type Shape } from './shapes.ts';

export interface Grid { nx: number; ny: number; nz: number; d: number; x0: number; y0: number; z0: number }

export interface Volume { grid: Grid; material: Uint8Array; organ: Uint8Array }

export const OUTSIDE = 255;

export function voxelize(shapes: Shape[], grid: Grid): Volume {
  const { nx, ny, nz, d, x0, y0, z0 } = grid;
  const material = new Uint8Array(nx * ny * nz).fill(AIR);
  const organ = new Uint8Array(nx * ny * nz).fill(OUTSIDE);
  for (let k = 0; k < nz; k++) {
    const z = z0 + (k + 0.5) * d;
    for (const shape of shapes) {
      if (z < shape.zMin || z > shape.zMax) continue;
      const s = shape.section(z);
      if (!s) continue;
      const mat = materialIndex(shape.material);
      const org = organIndex(shape.organ);
      const rx = Math.hypot(s.a * s.cos, s.b * s.sin);
      const ry = Math.hypot(s.a * s.sin, s.b * s.cos);
      const i0 = Math.max(0, Math.floor((s.cx - rx - x0) / d));
      const i1 = Math.min(nx - 1, Math.ceil((s.cx + rx - x0) / d));
      const j0 = Math.max(0, Math.floor((Math.max(s.lo, s.cy - ry) - y0) / d));
      const j1 = Math.min(ny - 1, Math.ceil((Math.min(s.hi, s.cy + ry) - y0) / d));
      for (let j = j0; j <= j1; j++) {
        const y = y0 + (j + 0.5) * d;
        for (let i = i0; i <= i1; i++) {
          if (!contains(s, x0 + (i + 0.5) * d, y)) continue;
          const v = i + nx * (j + ny * k);
          material[v] = mat;
          organ[v] = org;
        }
      }
    }
  }
  return { grid, material, organ };
}
