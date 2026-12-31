import { EXTENT, HALF_WIDTH, cutLayer, type Anatomy } from '../body/model/anatomy.ts';
import { AIR, MATERIALS, linearAttenuationKev } from '../body/model/materials.ts';
import { bitmap } from './Canvas.tsx';

const D = 0.4;
const FINE = 4;
const cache = new WeakMap<Anatomy, Map<boolean, OffscreenCanvas>>();

/** The arms are always drawn, but faint when they are not part of the scan. */
export function scoutImage(anatomy: Anatomy, arms: boolean): OffscreenCanvas {
  const made = cache.get(anatomy) ?? new Map<boolean, OffscreenCanvas>();
  cache.set(anatomy, made);
  const known = made.get(arms);
  if (known) return known;
  const [bottom, top] = EXTENT[anatomy.sex];
  const nx = Math.round((2 * HALF_WIDTH) / D);
  const nz = Math.round((top - bottom) / D);
  const mu = MATERIALS.map((m, i) => (i === AIR ? 0 : linearAttenuationKev(m, 70) * anatomy.d * 2));
  const image = bitmap(nx, nz, (data) => {
    for (let k = 0; k < nz; k++) {
      const z = bottom + (k + 0.5) * D;
      const [all, scanned] = [true, arms].map((shown) => {
        const { material } = cutLayer({ anatomy, arms: shown }, z);
        const line = new Float64Array(nx);
        for (let i = 0; i < nx; i++) {
          const column = Math.floor(((i + 0.5) * D - HALF_WIDTH - anatomy.x0) / anatomy.d);
          if (column < 0 || column >= anatomy.nx) continue;
          for (let j = 0; j < anatomy.ny; j += 2) line[i] += mu[material[j * anatomy.nx + column]];
        }
        return line;
      });
      for (let i = 0; i < nx; i++) {
        const p = ((nz - 1 - k) * nx + i) * FINE;
        const v = 255 * Math.min(1, (all[i] / 6.2) ** 1.1);
        data[p] = v * 0.86; data[p + 1] = v * 0.95; data[p + 2] = v;
        data[p + 3] = all[i] < 0.05 ? 0 : scanned[i] > 0.05 ? 255 : 90;
      }
    }
  });
  made.set(arms, image);
  return image;
}
