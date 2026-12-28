import { AIR, MATERIALS, WATER, interpolateMev } from '../../body/model/materials.ts';
import type { Volume } from '../../body/model/voxels.ts';

export type Modality = 'photon' | 'proton';
export interface Beam { angle: number; weight: number }
export type Vec3 = [number, number, number];

export const SOURCE_DISTANCE: Record<Modality, number> = { photon: 100, proton: 200 };

export const SPECTRUM_6MV = {
  mev: [0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.25, 1.5, 2, 3, 4, 5, 6],
  number: [0.001, 0.01, 0.02, 0.03, 0.068, 0.09, 0.101, 0.1, 0.131, 0.188, 0.14, 0.09, 0.03, 0.005],
};
export const MEAN_MEV = SPECTRUM_6MV.mev.reduce((s, e, i) => s + e * SPECTRUM_6MV.number[i], 0)
  / SPECTRUM_6MV.number.reduce((a, b) => a + b, 0);

export const waterAttenuation = (mev: number) =>
  interpolateMev(WATER.photo, mev) + interpolateMev(WATER.compton, mev) + interpolateMev(WATER.pair, mev);

export interface BeamFrame { source: Vec3; axis: Vec3; side: Vec3; isocenter: Vec3; distance: number }

export function beamFrame(angle: number, isocenter: Vec3, distance: number): BeamFrame {
  const t = (angle * Math.PI) / 180;
  const axis: Vec3 = [-Math.sin(t), Math.cos(t), 0];
  return {
    axis, side: [Math.cos(t), Math.sin(t), 0], isocenter, distance,
    source: [isocenter[0] - distance * axis[0], isocenter[1] - distance * axis[1], isocenter[2]],
  };
}

export const CELL = 0.25;
export const CELLS = 96;
const HALF = (CELL * CELLS) / 2;

export interface Aperture { open: Uint8Array; soft: Float32Array; area: number }

const SOURCE_BLUR = 0.2;

function blur(open: Uint8Array): Float32Array {
  const reach = 3;
  const g = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-0.5 * (((i - reach) * CELL) / SOURCE_BLUR) ** 2));
  const total = g.reduce((a, b) => a + b, 0);
  let field = Float32Array.from(open);
  for (const stride of [1, CELLS]) {
    const next = new Float32Array(field.length);
    for (let i = 0; i < field.length; i++) {
      const across = stride === 1 ? i % CELLS : Math.floor(i / CELLS);
      for (let k = -reach; k <= reach; k++) {
        if (across + k >= 0 && across + k < CELLS) next[i] += (g[k + reach] / total) * field[i + k * stride];
      }
    }
    field = next;
  }
  return field;
}

function finish(open: Uint8Array): Aperture {
  return { open, soft: blur(open), area: open.reduce((a, b) => a + b, 0) * CELL * CELL };
}

export const cellCenter = (i: number) => (i + 0.5) * CELL - HALF;

export function squareAperture(size: number): Aperture {
  const open = new Uint8Array(CELLS * CELLS);
  for (let j = 0; j < CELLS; j++) {
    for (let i = 0; i < CELLS; i++) {
      if (Math.abs(cellCenter(i)) < size / 2 && Math.abs(cellCenter(j)) < size / 2) open[j * CELLS + i] = 1;
    }
  }
  return finish(open);
}

export function projectPoint(frame: BeamFrame, x: number, y: number, z: number, out: Float64Array): void {
  const dx = x - frame.source[0];
  const dy = y - frame.source[1];
  const dz = z - frame.source[2];
  const depth = dx * frame.axis[0] + dy * frame.axis[1];
  const scale = frame.distance / depth;
  out[0] = (dx * frame.side[0] + dy * frame.side[1]) * scale;
  out[1] = dz * scale;
  out[2] = depth;
}

export function conformalAperture(volume: Volume, target: Uint32Array, frame: BeamFrame, margin: number): Aperture {
  const open = new Uint8Array(CELLS * CELLS);
  const p = new Float64Array(3);
  const reach = margin + volume.grid.d / 2;
  const cells = Math.ceil(reach / CELL);
  for (const v of target) {
    const [x, y, z] = voxelCenter(volume, v);
    projectPoint(frame, x, y, z, p);
    const ci = Math.floor((p[0] + HALF) / CELL);
    const cj = Math.floor((p[1] + HALF) / CELL);
    for (let j = Math.max(0, cj - cells); j <= Math.min(CELLS - 1, cj + cells); j++) {
      for (let i = Math.max(0, ci - cells); i <= Math.min(CELLS - 1, ci + cells); i++) {
        if (Math.hypot(cellCenter(i) - p[0], cellCenter(j) - p[1]) <= reach) open[j * CELLS + i] = 1;
      }
    }
  }
  return finish(open);
}

export function sampleAperture(field: Float32Array, u: number, v: number): number {
  const a = (u + HALF) / CELL - 0.5;
  const b = (v + HALF) / CELL - 0.5;
  const i = Math.floor(a);
  const j = Math.floor(b);
  if (i < 0 || j < 0 || i >= CELLS - 1 || j >= CELLS - 1) return 0;
  const f = a - i;
  const g = b - j;
  const k = j * CELLS + i;
  return (1 - g) * ((1 - f) * field[k] + f * field[k + 1]) + g * ((1 - f) * field[k + CELLS] + f * field[k + CELLS + 1]);
}

export function voxelCenter({ grid: g }: Volume, v: number): Vec3 {
  const i = v % g.nx;
  const j = Math.floor(v / g.nx) % g.ny;
  const k = Math.floor(v / (g.nx * g.ny));
  return [g.x0 + (i + 0.5) * g.d, g.y0 + (j + 0.5) * g.d, g.z0 + (k + 0.5) * g.d];
}

export function pathToSource(volume: Volume, scale: Float64Array, source: Vec3, x: number, y: number, z: number): number {
  const { grid: g, material } = volume;
  const dx = source[0] - x;
  const dy = source[1] - y;
  const dz = source[2] - z;
  const step = g.d / 2;
  const f = step / Math.hypot(dx, dy, dz);
  let a = (x - g.x0) / g.d + (0.5 * dx * f) / g.d;
  let b = (y - g.y0) / g.d + (0.5 * dy * f) / g.d;
  let c = (z - g.z0) / g.d + (0.5 * dz * f) / g.d;
  let sum = 0;
  while (a >= 0 && b >= 0 && c >= 0 && a < g.nx && b < g.ny && c < g.nz) {
    sum += scale[material[Math.floor(a) + g.nx * (Math.floor(b) + g.ny * Math.floor(c))]];
    a += (dx * f) / g.d;
    b += (dy * f) / g.d;
    c += (dz * f) / g.d;
  }
  return sum * step;
}

export const DENSITY = Float64Array.from(MATERIALS, (m, i) => (i === AIR ? 0.001205 : m.density));
