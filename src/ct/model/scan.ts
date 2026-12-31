import type { Anatomy } from '../../body/model/anatomy.ts';
import { AIR, WATER, linearAttenuationKev } from '../../body/model/materials.ts';
import { backproject, createFilter } from './fbp.ts';
import { measureQuality, tissueMeans, toHounsfield, trueImage, type Quality, type TissueMean, type Truth } from './image.ts';
import { createIterative } from './iterative.ts';
import { createScanner, viewAngle } from './scanner.ts';
import { GEOMETRY, WIDE, type Geometry, type ScanSettings } from './settings.ts';
import { buildSpectrum } from './spectrum.ts';
import { bodySlice } from './trace.ts';

export interface ScanProgress {
  phase: 'scanning' | 'solving' | 'done';
  view: number;
  iteration: number;
  size: number;
  hounsfield: Float32Array;
  geometry: Geometry;
  /** Photons counted by each detector at the latest angle. */
  counts: Float32Array;
}

export interface ScanResult extends ScanProgress {
  phase: 'done';
  sinogram: Float32Array[];
  truth: Truth;
  quality: Quality;
  meanKev: number;
  effectiveKev: number;
  fewestPhotons: number;
  /** The typical size of the noise inside the body, in HU. The iterative method has none to give, because it does not treat noise and body separately. */
  grain: number | null;
  absorbed: number;
  tissues: TissueMean[];
  /** The beam before and after the body: the share of its photons at each energy. */
  beam: { kev: number[]; before: number[]; after: number[]; meanAfter: number };
}

/** Turns energy at each photon energy into shares of the photons, which add up to 1. */
function photonShares(kev: number[], energy: ArrayLike<number>): number[] {
  const photons = kev.map((e, i) => energy[i] / e);
  const total = photons.reduce((a, b) => a + b, 0);
  return photons.map((n) => (total > 0 ? n / total : 0));
}

export const FBP_SIZE = 512;
export const ITERATIVE_SIZE = 256;
/** The noise is reconstructed on its own at this many points across, which is enough to tell its size. */
const GRAIN_SIZE = 64;
/** Without a filter the image has no scale of its own, so its brightest point is set to this, in HU. */
const BLUR_TOP = 200;

export function* runScan(anatomy: Anatomy, settings: ScanSettings, frames = 40, arms = false): Generator<ScanProgress & { sinogram: Float32Array[] }, ScanResult> {
  const { views } = settings;
  const slice = bodySlice({ anatomy, tumor: anatomy.sex === 'female' ? 'lung' : null, arms }, settings.z);
  const geometry = arms ? WIDE : GEOMETRY;
  const spectrum = buildSpectrum(settings.kvp);
  const measure = createScanner(slice, spectrum, settings, geometry);
  const iterative = settings.method === 'iterative';
  const size = iterative ? ITERATIVE_SIZE : FBP_SIZE;
  const filter = createFilter(settings.filter, geometry);
  const sinogram: Float32Array[] = [];
  let image = new Float32Array(size * size);
  const speckle = new Float32Array(GRAIN_SIZE ** 2);
  let fewestPhotons = Infinity;
  let absorbed = 0;
  let counts = new Float32Array(geometry.detectors);
  const through = new Float64Array(spectrum.kev.length);
  const every = Math.max(1, Math.ceil(views / frames));

  const water = linearAttenuationKev(WATER, spectrum.effectiveKev);
  const blurred = !iterative && settings.filter === 'none';
  const blurScale = () => (water * (1 + BLUR_TOP / 1000)) / Math.max(1e-9, image.reduce((a, b) => Math.max(a, b), 0));

  for (let v = 0; v < views; v++) {
    const m = measure(v);
    sinogram.push(m.line);
    fewestPhotons = Math.min(fewestPhotons, m.fewestPhotons);
    absorbed += m.absorbed;
    counts = m.counts as Float32Array<ArrayBuffer>;
    m.through.forEach((t, e) => { through[e] += t; });
    if (!iterative) {
      backproject(image, size, filter(m.line), viewAngle(v, views), views, geometry);
      if (settings.noise) backproject(speckle, GRAIN_SIZE, filter(m.chance), viewAngle(v, views), views, geometry);
    }
    if ((v + 1) % every === 0 && v + 1 < views) {
      const scale = blurred ? blurScale() : views / (v + 1);
      const shown = iterative ? image : image.map((x) => x * scale);
      yield { phase: 'scanning', view: v + 1, iteration: 0, size, hounsfield: toHounsfield(shown, spectrum.effectiveKev), sinogram, geometry, counts };
    }
  }
  if (iterative) {
    const solver = createIterative(sinogram, size, settings.smoothing, geometry);
    image = solver.image as Float32Array<ArrayBuffer>;
    for (let n = 1; n <= settings.iterations; n++) {
      solver.iterate();
      yield { phase: 'solving', view: views, iteration: n, size, hounsfield: toHounsfield(image, spectrum.effectiveKev), sinogram, geometry, counts };
    }
  }
  const scale = blurred ? blurScale() : 1;
  const hounsfield = toHounsfield(blurred ? image.map((x) => x * scale) : image, spectrum.effectiveKev);
  const truth = trueImage(slice, size, spectrum.effectiveKev, geometry);
  let [points, squared] = [0, 0];
  trueImage(slice, GRAIN_SIZE, spectrum.effectiveKev, geometry).material.forEach((m, k) => { if (m !== AIR) { points++; squared += speckle[k] ** 2; } });
  const after = photonShares(spectrum.kev, through);
  return {
    phase: 'done', view: views, iteration: iterative ? settings.iterations : 0, size, hounsfield, sinogram, truth,
    geometry, quality: measureQuality(hounsfield, truth, size), meanKev: spectrum.meanKev, effectiveKev: spectrum.effectiveKev, fewestPhotons, absorbed, counts,
    grain: iterative ? null : (1000 * scale * Math.sqrt(squared / Math.max(1, points))) / water,
    tissues: tissueMeans(hounsfield, truth, size),
    beam: { kev: spectrum.kev, before: photonShares(spectrum.kev, spectrum.weight), after, meanAfter: after.reduce((s, n, i) => s + n * spectrum.kev[i], 0) },
  };
}

export function scanToEnd(anatomy: Anatomy, settings: ScanSettings, arms = false): ScanResult {
  const run = runScan(anatomy, settings, 1, arms);
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}
