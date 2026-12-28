import { MATERIALS, WATER, materialIndex, type Material } from '../../body/model/materials.ts';
import type { Volume } from '../../body/model/voxels.ts';
import { CELLS, cellCenter, DENSITY, pathToSource, projectPoint, voxelCenter, type Aperture, type BeamFrame } from './beam.ts';

const MASS = 938.272;
const ELECTRON = 0.510999;
const STEP = 0.5;
const MAX_MEV = 260;

export const NONELASTIC_PER_CM = 0.012;
export const NONELASTIC_LOCAL = 0.6;
export const SPOT_SIGMA = 0.4;
const RANGE_SPREAD = 0.15;
const DEPTH_STEP = 0.1;
const DEPTHS = 420;

export function massStopping(m: Material, mev: number): number {
  const gamma = 1 + mev / MASS;
  const beta2 = 1 - 1 / gamma ** 2;
  const most = (2 * ELECTRON * beta2 * gamma ** 2) / (1 + (2 * gamma * ELECTRON) / MASS + (ELECTRON / MASS) ** 2);
  const excitation = m.excitationEv * 1e-6;
  return ((0.307075 * m.electronsPerGram) / beta2) * (0.5 * Math.log((2 * ELECTRON * beta2 * gamma ** 2 * most) / excitation ** 2) - beta2);
}

const COUNT = MAX_MEV / STEP + 1;
let table: { perCm: (material: number, mev: number) => number } | null = null;

export function protonStoppingTable(): { perCm: (material: number, mev: number) => number } {
  if (table) return table;
  const rows = MATERIALS.map((m) => Float64Array.from({ length: COUNT }, (_, i) => m.density * massStopping(m, Math.max(1, i * STEP))));
  table = {
    perCm: (material, mev) => {
      const x = Math.min(COUNT - 1.0001, mev / STEP);
      const i = Math.floor(x);
      return rows[material][i] + (x - i) * (rows[material][i + 1] - rows[material][i]);
    },
  };
  return table;
}

export const RELATIVE_STOPPING = Float64Array.from(MATERIALS, (m) => (m.density * massStopping(m, 100)) / massStopping(WATER, 100));

const waterRange = (() => {
  const r = new Float64Array(COUNT * 4);
  const h = STEP / 4;
  r[4] = 0.0025;
  for (let i = 5; i < r.length; i++) r[i] = r[i - 1] + h / massStopping(WATER, (i - 0.5) * h);
  for (let i = 0; i < 4; i++) r[i] = (0.0025 * i) / 4;
  return r;
})();

export function rangeFromEnergy(mev: number): number {
  const x = Math.min(waterRange.length - 1.0001, (mev * 4) / STEP);
  const i = Math.floor(x);
  return waterRange[i] + (x - i) * (waterRange[i + 1] - waterRange[i]);
}

export function energyFromRange(cm: number): number {
  if (cm <= 0) return 0;
  let [lo, hi] = [0, waterRange.length - 1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (waterRange[mid] <= cm) lo = mid; else hi = mid;
  }
  return ((lo + (cm - waterRange[lo]) / (waterRange[hi] - waterRange[lo])) * STEP) / 4;
}

const curves = new Map<number, Float64Array>();

export function braggCurve(range: number): Float64Array {
  const key = Math.round(range * 100);
  const known = curves.get(key);
  if (known) return known;
  const sigma = Math.hypot(0.012 * range ** 0.935, RANGE_SPREAD);
  const out = new Float64Array(DEPTHS);
  let total = 0;
  for (let k = -12; k <= 12; k++) {
    const w = Math.exp(-0.5 * (k / 4) ** 2);
    total += w;
    const reach = range + (k / 4) * sigma;
    for (let i = 0; i < DEPTHS; i++) {
      const depth = i * DEPTH_STEP;
      const left = reach - depth;
      if (left <= -DEPTH_STEP / 2) break;
      const before = energyFromRange(left + DEPTH_STEP / 2);
      const after = energyFromRange(Math.max(0, left - DEPTH_STEP / 2));
      const alive = Math.exp(-NONELASTIC_PER_CM * depth);
      out[i] += w * alive * ((before - after) / DEPTH_STEP + NONELASTIC_PER_CM * NONELASTIC_LOCAL * (before + after) / 2);
    }
  }
  for (let i = 0; i < DEPTHS; i++) out[i] /= total;
  curves.set(key, out);
  return out;
}

export function interpolateDepth(curve: Float64Array, depth: number): number {
  const x = depth / DEPTH_STEP;
  const i = Math.floor(x);
  if (i < 0) return curve[0];
  if (i >= DEPTHS - 1) return 0;
  return curve[i] + (x - i) * (curve[i + 1] - curve[i]);
}

export interface Layer { mev: number; mevSpread: number; weight: number; range: number }
export interface SpreadPeak { layers: Layer[]; curve: Float64Array }

const LAYER_GAP = 0.4;
const peaks = new Map<string, SpreadPeak>();

export function spreadPeak(near: number, far: number): SpreadPeak {
  const a = Math.round(Math.max(0.5, near) / 0.2) * 0.2;
  const b = Math.round(Math.max(a + 0.4, far) / 0.2) * 0.2;
  const key = `${a.toFixed(1)}:${b.toFixed(1)}`;
  const known = peaks.get(key);
  if (known) return known;
  const n = Math.max(2, Math.ceil((b - a) / LAYER_GAP) + 1);
  const ranges = Array.from({ length: n }, (_, i) => b - (i * (b - a)) / (n - 1));
  const base = ranges.map(braggCurve);
  const from = Math.round(a / DEPTH_STEP);
  const to = Math.round(b / DEPTH_STEP);
  const weights = ranges.map((_, i) => (i === 0 ? 0.03 : 0.01));
  const curve = new Float64Array(DEPTHS);
  const combine = () => {
    curve.fill(0);
    base.forEach((c, k) => { for (let i = 0; i < DEPTHS; i++) curve[i] += weights[k] * c[i]; });
  };
  for (let round = 0; round < 60; round++) {
    combine();
    base.forEach((c, k) => {
      let top = 0;
      let bottom = 0;
      for (let i = from; i <= to; i++) { top += c[i]; bottom += c[i] * curve[i]; }
      weights[k] *= top / bottom;
    });
  }
  combine();
  const layers = ranges.map((range, k): Layer => {
    const mev = energyFromRange(range);
    return { mev, mevSpread: RANGE_SPREAD * massStopping(WATER, mev), weight: weights[k], range };
  });
  const averaged = curve.map((_, i) => {
    const pick = (k: number) => curve[Math.max(0, Math.min(DEPTHS - 1, i + k))];
    return (pick(-2) / 2 + pick(-1) + pick(0) + pick(1) + pick(2) / 2) / 4;
  });
  const result = { layers, curve: averaged };
  peaks.set(key, result);
  return result;
}

export const SCATTER = 12;

const SCATTER_DENSITY = Float64Array.from(MATERIALS, (m) => m.density / m.radiationLength);
const TRACK_STEP = 0.2;
const TRACK_HALF = 40;

function spreadAlong(volume: Volume, frame: BeamFrame, u: number, v: number, range: number): Float64Array {
  const { grid: g, material } = volume;
  const out = new Float64Array((2 * TRACK_HALF) / TRACK_STEP + 1);
  const h = TRACK_STEP;
  let [m0, m1, m2, depth] = [0, 0, 0, 0];
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.sqrt(SPOT_SIGMA ** 2 + m2);
    const along = (i + 0.5) * h - TRACK_HALF;
    const f = 1 + along / frame.distance;
    const a = Math.floor((frame.isocenter[0] + along * frame.axis[0] + f * u * frame.side[0] - g.x0) / g.d);
    const b = Math.floor((frame.isocenter[1] + along * frame.axis[1] + f * u * frame.side[1] - g.y0) / g.d);
    const c = Math.floor((frame.isocenter[2] + f * v - g.z0) / g.d);
    let power = 0;
    if (a >= 0 && b >= 0 && c >= 0 && a < g.nx && b < g.ny && c < g.nz) {
      const m = material[a + g.nx * (b + g.ny * c)];
      const mev = energyFromRange(range - depth);
      if (mev > 2) power = (SCATTER / ((mev * (mev + 2 * MASS)) / (mev + MASS))) ** 2 * SCATTER_DENSITY[m];
      depth += h * RELATIVE_STOPPING[m];
    }
    m2 += 2 * h * m1 + h * h * m0 + (power * h ** 3) / 3;
    m1 += h * m0 + (power * h * h) / 2;
    m0 += power * h;
  }
  return out;
}

export interface Spot { u: number; v: number; layers: Layer[]; peak: SpreadPeak; spread: Float64Array }
export interface SpotPlan { spots: Spot[]; spacing: number }

const SPACING = 0.5;

export function planSpots(volume: Volume, target: Uint32Array, frame: BeamFrame, aperture: Aperture, rangeMargin: number): SpotPlan {
  const p = new Float64Array(3);
  const half = volume.grid.d / 2;
  const points = Array.from(target, (v) => {
    const [x, y, z] = voxelCenter(volume, v);
    projectPoint(frame, x, y, z, p);
    return { u: p[0], v: p[1], depth: pathToSource(volume, RELATIVE_STOPPING, frame.source, x, y, z) };
  });
  const spots: Spot[] = [];
  for (let j = 0; j < CELLS; j += SPACING / 0.25) {
    for (let i = 0; i < CELLS; i += SPACING / 0.25) {
      if (!aperture.open[j * CELLS + i]) continue;
      const u = cellCenter(i);
      const v = cellCenter(j);
      let near = Infinity;
      let far = 0;
      for (let radius = 0.5; far === 0 && radius < 4; radius += 0.5) {
        for (const q of points) {
          if (Math.hypot(q.u - u, q.v - v) > radius) continue;
          near = Math.min(near, q.depth - half);
          far = Math.max(far, q.depth + half);
        }
      }
      if (far === 0) continue;
      const extra = rangeMargin * far + 0.1;
      const peak = spreadPeak(near - extra, far + extra);
      const range = far + extra;
      spots.push({ u, v, layers: peak.layers, peak, spread: spreadAlong(volume, frame, u, v, range) });
    }
  }
  return { spots, spacing: SPACING };
}

export function protonDose(volume: Volume, frame: BeamFrame, plan: SpotPlan): Float32Array {
  const { nx, ny, nz } = volume.grid;
  const dose = new Float32Array(nx * ny * nz);
  if (!plan.spots.length) return dose;
  const n = 2 * CELLS;
  const lookup = new Int32Array(n * n).fill(-1);
  const place = (x: number) => Math.round((x - cellCenter(0)) / SPACING) + 24;
  plan.spots.forEach((s, i) => { lookup[place(s.v) * n + place(s.u)] = i; });
  const deepest = Math.max(...plan.spots.map((s) => s.layers[0].range)) + 1;
  const edge = 2.6;
  const [u0, u1, v0, v1] = plan.spots.reduce((b, s) => [Math.min(b[0], s.u), Math.max(b[1], s.u), Math.min(b[2], s.v), Math.max(b[3], s.v)], [1e9, -1e9, 1e9, -1e9]);
  const p = new Float64Array(3);
  const air = materialIndex('air');
  for (let v = 0; v < dose.length; v++) {
    if (volume.material[v] === air && volume.organ[v] === 255) continue;
    const [x, y, z] = voxelCenter(volume, v);
    projectPoint(frame, x, y, z, p);
    const [a, b, along] = p;
    if (a < u0 - edge || a > u1 + edge || b < v0 - edge || b > v1 + edge) continue;
    const depth = pathToSource(volume, RELATIVE_STOPPING, frame.source, x, y, z);
    if (depth > deepest) continue;
    const ci = place(a);
    const cj = place(b);
    const track = Math.max(0, Math.min((2 * TRACK_HALF) / TRACK_STEP, Math.round((along - frame.distance + TRACK_HALF) / TRACK_STEP)));
    let sum = 0;
    for (let j = Math.max(0, cj - 6); j <= Math.min(n - 1, cj + 6); j++) {
      for (let i = Math.max(0, ci - 6); i <= Math.min(n - 1, ci + 6); i++) {
        const k = lookup[j * n + i];
        if (k < 0) continue;
        const s = plan.spots[k];
        const sigma = s.spread[track];
        const r2 = (s.u - a) ** 2 + (s.v - b) ** 2;
        if (r2 > 12 * sigma * sigma) continue;
        sum += (interpolateDepth(s.peak.curve, depth) * Math.exp(-r2 / (2 * sigma * sigma))) / (2 * Math.PI * sigma * sigma);
      }
    }
    const m = volume.material[v];
    dose[v] = (sum * SPACING ** 2 * (frame.distance / along) ** 2 * RELATIVE_STOPPING[m]) / DENSITY[m];
  }
  return dose;
}
