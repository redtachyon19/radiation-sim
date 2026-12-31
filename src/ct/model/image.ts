import { AIR, MATERIALS, MATERIAL_NAMES, type MaterialName, WATER, linearAttenuationKev } from '../../body/model/materials.ts';
import { GEOMETRY, type Geometry } from './settings.ts';
import type { Slice } from './trace.ts';

export function toHounsfield(image: Float32Array, kev: number): Float32Array {
  const water = linearAttenuationKev(WATER, kev);
  return image.map((mu) => 1000 * (mu / water - 1));
}

export interface Truth { material: Uint8Array; hounsfield: Float32Array }

export function trueImage(slice: Slice, size: number, kev: number, g: Geometry = GEOMETRY): Truth {
  const water = linearAttenuationKev(WATER, kev);
  const value = MATERIALS.map((m, i) => (i === AIR ? -1000 : 1000 * (linearAttenuationKev(m, kev) / water - 1)));
  const pixel = g.fieldOfView / size;
  const material = new Uint8Array(size * size);
  const hounsfield = new Float32Array(size * size);
  const samples = [-0.25, 0.25];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) * pixel - g.fieldOfView / 2;
      const y = (j + 0.5) * pixel - g.fieldOfView / 2;
      let sum = 0;
      for (const a of samples) for (const b of samples) sum += value[slice.materialAt(x + a * pixel, y + b * pixel)];
      hounsfield[j * size + i] = sum / 4;
      material[j * size + i] = slice.materialAt(x, y);
    }
  }
  return { material, hounsfield };
}

export interface Quality { softError: number; softBias: number }

const COMPARED = 150;

export function measureQuality(measured: Float32Array, truth: Truth, size: number): Quality {
  let n = 0;
  let sum = 0;
  let squared = 0;
  const t = truth.hounsfield;
  const gap = Math.max(2, Math.round(size / 110));
  const near: number[] = [];
  for (let a = -gap; a <= gap; a++) for (let b = -gap; b <= gap; b++) near.push(a * size + b);
  for (let j = gap; j < size - gap; j++) {
    for (let i = gap; i < size - gap; i++) {
      const k = j * size + i;
      if (Math.abs(t[k]) > COMPARED || !near.every((m) => Math.abs(t[k + m] - t[k]) < 1)) continue;
      const e = measured[k] - t[k];
      n++; sum += e; squared += e * e;
    }
  }
  return n ? { softError: Math.sqrt(squared / n), softBias: sum / n } : { softError: NaN, softBias: NaN };
}

export interface TissueMean { name: MaterialName; pixels: number; truth: number; measured: number }

/** The average CT number of every tissue in the slice, largest first. Edges are left out, because a pixel there mixes two tissues. */
export function tissueMeans(measured: Float32Array, { material, hounsfield }: Truth, size: number): TissueMean[] {
  const means = MATERIAL_NAMES.map((name) => ({ name, pixels: 0, truth: 0, measured: 0 }));
  for (let j = 1; j < size - 1; j++) {
    for (let i = 1; i < size - 1; i++) {
      const k = j * size + i;
      const m = material[k];
      if (m === AIR || ![-size - 1, -size, -size + 1, -1, 1, size - 1, size, size + 1].every((near) => material[k + near] === m)) continue;
      means[m].pixels++; means[m].truth += hounsfield[k]; means[m].measured += measured[k];
    }
  }
  return means.filter((t) => t.pixels >= 20).map((t) => ({ ...t, truth: t.truth / t.pixels, measured: t.measured / t.pixels })).sort((a, b) => b.pixels - a.pixels);
}
