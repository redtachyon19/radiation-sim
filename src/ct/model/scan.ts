import type { Anatomy } from '../../body/model/anatomy.ts';
import { backproject, createFilter } from './fbp.ts';
import { measureQuality, toHounsfield, trueImage, type Quality, type Truth } from './image.ts';
import { createIterative } from './iterative.ts';
import { createScanner, viewAngle } from './scanner.ts';
import { GEOMETRY, type ScanSettings } from './settings.ts';
import { buildSpectrum } from './spectrum.ts';
import { bodySlice } from './trace.ts';

export interface ScanProgress {
  phase: 'scanning' | 'solving' | 'done';
  view: number;
  iteration: number;
  size: number;
  hounsfield: Float32Array;
}

export interface ScanResult extends ScanProgress {
  phase: 'done';
  sinogram: Float32Array[];
  truth: Truth;
  quality: Quality;
  meanKev: number;
  effectiveKev: number;
  fewestPhotons: number;
}

export const FBP_SIZE = 512;
export const ITERATIVE_SIZE = 256;

export function* runScan(anatomy: Anatomy, settings: ScanSettings, frames = 40): Generator<ScanProgress & { sinogram: Float32Array[] }, ScanResult> {
  const { views } = settings;
  const slice = bodySlice({ anatomy, tumor: anatomy.sex === 'female' ? 'lung' : null, implant: settings.implant }, settings.z);
  const spectrum = buildSpectrum(settings.kvp);
  const measure = createScanner(slice, spectrum, settings);
  const iterative = settings.method === 'iterative';
  const size = iterative ? ITERATIVE_SIZE : FBP_SIZE;
  const filter = createFilter(settings.filter);
  const sinogram: Float32Array[] = [];
  let image = new Float32Array(size * size);
  let fewestPhotons = Infinity;
  const every = Math.max(1, Math.ceil(views / frames));

  for (let v = 0; v < views; v++) {
    const m = measure(v);
    sinogram.push(m.line);
    fewestPhotons = Math.min(fewestPhotons, m.fewestPhotons);
    if (!iterative) backproject(image, size, filter(m.line), viewAngle(v, views), views);
    if ((v + 1) % every === 0 && v + 1 < views) {
      const shown = iterative ? image : image.map((x) => (x * views) / (v + 1));
      yield { phase: 'scanning', view: v + 1, iteration: 0, size, hounsfield: toHounsfield(shown, spectrum.effectiveKev), sinogram };
    }
  }
  if (iterative) {
    const solver = createIterative(sinogram, size, settings.smoothing);
    image = solver.image as Float32Array<ArrayBuffer>;
    for (let n = 1; n <= settings.iterations; n++) {
      solver.iterate();
      yield { phase: 'solving', view: views, iteration: n, size, hounsfield: toHounsfield(image, spectrum.effectiveKev), sinogram };
    }
  }
  const hounsfield = toHounsfield(image, spectrum.effectiveKev);
  const truth = trueImage(slice, size, spectrum.effectiveKev);
  return {
    phase: 'done', view: views, iteration: iterative ? settings.iterations : 0, size, hounsfield, sinogram, truth,
    quality: measureQuality(hounsfield, truth, size), meanKev: spectrum.meanKev, effectiveKev: spectrum.effectiveKev, fewestPhotons,
  };
}

export function scanToEnd(anatomy: Anatomy, settings: ScanSettings): ScanResult {
  const run = runScan(anatomy, settings, 1);
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}

export const measurementCount = (views: number) => views * GEOMETRY.detectors;
