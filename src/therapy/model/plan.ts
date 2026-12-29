import type { Volume } from '../../body/model/voxels.ts';
import { SOURCE_DISTANCE, beamFrame, conformalAperture, type Aperture, type Beam, type BeamFrame, type Modality } from './beam.ts';
import { isInside, type Patient } from './cases.ts';
import { photonMonteCarlo, protonMonteCarlo } from './montecarlo.ts';
import { photonDose } from './photon.ts';
import { planSpots, protonDose, type SpotPlan } from './proton.ts';

export interface PlanSettings { modality: Modality; margin: number; beams: Beam[]; prescription: number }

export const DEFAULT_MARGIN: Record<Modality, number> = { photon: 0.8, proton: 0.5 };
export const RANGE_MARGIN = 0.025;

export interface PreparedBeam { frame: BeamFrame; aperture: Aperture; spots: SpotPlan | null }

export function prepareBeam(patient: Patient, modality: Modality, angle: number, margin: number): PreparedBeam {
  const frame = beamFrame(angle, patient.case.isocenter, SOURCE_DISTANCE[modality]);
  const aperture = conformalAperture(patient.volume, patient.target, frame, margin);
  return { frame, aperture, spots: modality === 'proton' ? planSpots(patient.volume, patient.target, frame, aperture, RANGE_MARGIN) : null };
}

export const fastDose = (volume: Volume, b: PreparedBeam): Float32Array =>
  (b.spots ? protonDose(volume, b.frame, b.spots) : photonDose(volume, b.frame, b.aperture));

export const monteCarloDose = (volume: Volume, b: PreparedBeam, histories: number, seed: number): Float32Array =>
  (b.spots ? protonMonteCarlo(volume, b.frame, b.spots, histories, seed) : photonMonteCarlo(volume, b.frame, b.aperture, histories, seed));

export function meanOver(dose: ArrayLike<number>, voxels: Uint32Array): number {
  let sum = 0;
  for (const v of voxels) sum += dose[v];
  return voxels.length ? sum / voxels.length : 0;
}

export function beamFactors(patient: Patient, doses: Float32Array[], beams: Beam[], prescription: number): number[] {
  const total = beams.reduce((s, b) => s + b.weight, 0);
  return doses.map((d, i) => {
    const mean = meanOver(d, patient.target);
    return total > 0 && mean > 0 ? (prescription * beams[i].weight) / (total * mean) : 0;
  });
}

export function combine(doses: Float32Array[], factors: number[], length: number): Float32Array {
  const out = new Float32Array(length);
  doses.forEach((d, i) => { for (let v = 0; v < length; v++) out[v] += factors[i] * d[v]; });
  return out;
}

export interface StructureDose { id: string; mean: number; high: number; low: number; volumeAbove: Float32Array }

export const DVH_POINTS = 101;
export const DVH_SPAN = 1.2;

export function summarize(patient: Patient, dose: Float32Array, prescription: number): StructureDose[] {
  return patient.structures.map(({ id, voxels }) => {
    const values = Float32Array.from(voxels, (v) => dose[v]).sort();
    const n = values.length;
    const volumeAbove = new Float32Array(DVH_POINTS);
    let k = 0;
    for (let i = 0; i < DVH_POINTS; i++) {
      const level = (i / (DVH_POINTS - 1)) * DVH_SPAN * prescription;
      while (k < n && values[k] < level) k++;
      volumeAbove[i] = n ? (100 * (n - k)) / n : 0;
    }
    const at = (f: number) => (n ? values[Math.min(n - 1, Math.floor(f * n))] : 0);
    return { id, mean: meanOver(dose, voxels), high: at(0.98), low: at(0.05), volumeAbove };
  });
}

export function bodyDose(patient: Patient, dose: Float32Array): number {
  const { volume, target } = patient;
  const inTarget = new Set(target);
  let sum = 0;
  for (let v = 0; v < dose.length; v++) if (isInside(volume, v) && !inTarget.has(v)) sum += dose[v];
  return sum * volume.grid.d ** 3 * 1e-3;
}

export function hotSpot(patient: Patient, dose: Float32Array): number {
  const { volume, target, case: { prescription } } = patient;
  const { nx, ny, nz } = volume.grid;
  const inTarget = new Set(target);
  let hottest = 0;
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = i + nx * (j + ny * k);
    if (dose[v] < 0.5 * prescription || inTarget.has(v) || !isInside(volume, v)) continue;
    let [sum, count] = [0, 0];
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const w = v + a + nx * (b + ny * c);
      if (inTarget.has(w) || !isInside(volume, w)) continue;
      sum += dose[w];
      count++;
    }
    if (count >= 14) hottest = Math.max(hottest, sum / count);
  }
  return hottest;
}

export interface Agreement { passing: number; compared: number; difference: number }

export function compareDoses(volume: Volume, reference: Float32Array, tested: Float32Array, prescription: number, percent = 3, distance = 0.3): Agreement {
  const { nx, ny, nz, d } = volume.grid;
  const limit = (percent / 100) * prescription;
  const steps: [number, number, number, number][] = [];
  const n = 3;
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (let k = -n; k <= n; k++) {
    const r = Math.hypot(i, j, k) / n;
    if (r <= 1) steps.push([(i * distance) / n / d, (j * distance) / n / d, (k * distance) / n / d, r * r]);
  }
  steps.sort((a, b) => a[3] - b[3]);
  let passing = 0;
  let compared = 0;
  let squared = 0;
  let high = 0;
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = i + nx * (j + ny * k);
    if (reference[v] < 0.1 * prescription || !isInside(volume, v)) continue;
    compared++;
    if (reference[v] > 0.5 * prescription) { high++; squared += (tested[v] - reference[v]) ** 2; }
    for (const [a, b, c, r2] of steps) {
      const [x, y, z] = [i + a, j + b, k + c];
      const [p, q, s] = [Math.floor(x), Math.floor(y), Math.floor(z)];
      const [f, g, h] = [x - p, y - q, z - s];
      const w = p + nx * (q + ny * s);
      const near = r2 === 0 ? tested[v]
        : (1 - h) * ((1 - g) * ((1 - f) * tested[w] + f * tested[w + (f ? 1 : 0)]) + g * ((1 - f) * tested[w + (g ? nx : 0)] + f * tested[w + (g ? nx : 0) + (f ? 1 : 0)]))
        + h * ((1 - g) * ((1 - f) * tested[w + (h ? nx * ny : 0)] + f * tested[w + (h ? nx * ny : 0) + (f ? 1 : 0)])
          + g * ((1 - f) * tested[w + (h ? nx * ny : 0) + (g ? nx : 0)] + f * tested[w + (h ? nx * ny : 0) + (g ? nx : 0) + (f ? 1 : 0)]));
      if (((near - reference[v]) / limit) ** 2 + r2 <= 1) { passing++; break; }
    }
  }
  return { passing: compared ? (100 * passing) / compared : NaN, compared, difference: high ? (100 * Math.sqrt(squared / high)) / prescription : NaN };
}
