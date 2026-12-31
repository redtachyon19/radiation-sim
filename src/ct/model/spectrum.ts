import { CT_KEV, FILTERS, MATERIALS, WATER, linearAttenuationKev } from '../../body/model/materials.ts';

export interface Spectrum {
  kev: number[];
  weight: number[];
  attenuation: Float64Array[];
  meanKev: number;
  effectiveKev: number;
}

const ALUMINIUM_CM = 0.6;
const TUNGSTEN_CM = 0.0008;
const REFERENCE_WATER_CM = 20;
const STEP = 2;

function tubeOutput(kev: number, kvp: number): number {
  if (kev >= kvp) return 0;
  const i = kev - CT_KEV[0];
  const filter = FILTERS.aluminium.density * FILTERS.aluminium.kv[i] * ALUMINIUM_CM + FILTERS.tungsten.density * FILTERS.tungsten.kv[i] * TUNGSTEN_CM;
  const bremsstrahlung = (kvp - kev) / kev;
  const overvoltage = Math.max(0, kvp / 69.5 - 1) ** 1.63;
  const lines = overvoltage * (0.9 * Math.exp(-(((kev - 59) / 1.2) ** 2)) + 0.28 * Math.exp(-(((kev - 67) / 1.2) ** 2)));
  return (bremsstrahlung + lines) * Math.exp(-filter);
}

export function buildSpectrum(kvp: number): Spectrum {
  const kev: number[] = [];
  for (let e = 21; e < kvp; e += STEP) kev.push(e);
  return describe(kev, kev.map((e) => tubeOutput(e, kvp)));
}

export const singleEnergy = (kev: number): Spectrum => describe([kev], [1]);

function describe(kev: number[], photons: number[]): Spectrum {
  const energy = photons.map((n, i) => n * kev[i]);
  const total = energy.reduce((a, b) => a + b, 0);
  const weight = energy.map((w) => w / total);
  const attenuation = MATERIALS.map((m) => Float64Array.from(kev, (e) => linearAttenuationKev(m, e)));
  const meanKev = photons.reduce((s, n, i) => s + n * kev[i], 0) / photons.reduce((a, b) => a + b, 0);
  let transmitted = 0;
  weight.forEach((w, i) => { transmitted += w * Math.exp(-linearAttenuationKev(WATER, kev[i]) * REFERENCE_WATER_CM); });
  const target = -Math.log(transmitted) / REFERENCE_WATER_CM;
  let [lo, hi] = [CT_KEV[0], CT_KEV[CT_KEV.length - 1]];
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (linearAttenuationKev(WATER, mid) > target) lo = mid; else hi = mid;
  }
  return { kev, weight, attenuation, meanKev, effectiveKev: (lo + hi) / 2 };
}

/** The part of the beam's energy that gets through. `through` collects it for each photon energy. */
export function transmission(s: Spectrum, lengths: ArrayLike<number>, through?: Float64Array): number {
  let sum = 0;
  for (let e = 0; e < s.kev.length; e++) {
    let line = 0;
    for (let m = 0; m < lengths.length; m++) if (lengths[m] > 0) line += lengths[m] * s.attenuation[m][e];
    const left = s.weight[e] * Math.exp(-line);
    sum += left;
    if (through) through[e] += left;
  }
  return sum;
}

export function waterCorrector(s: Spectrum): (line: number) => number {
  const step = 0.25;
  const table = Array.from({ length: 401 }, (_, i) => {
    let t = 0;
    s.weight.forEach((w, e) => { t += w * Math.exp(-linearAttenuationKev(WATER, s.kev[e]) * i * step); });
    return -Math.log(t);
  });
  const mu = linearAttenuationKev(WATER, s.effectiveKev);
  return (line) => {
    if (line <= 0) return line;
    let [lo, hi] = [0, 400];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (table[mid] <= line) lo = mid; else hi = mid;
    }
    return mu * step * (lo + (line - table[lo]) / (table[lo + 1] - table[lo]));
  };
}
