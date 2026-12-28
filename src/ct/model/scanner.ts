import { AIR } from '../../body/model/materials.ts';
import { mulberry32 } from '../../shared/random.ts';
import { GEOMETRY } from './settings.ts';
import { transmission, waterCorrector, type Spectrum } from './spectrum.ts';
import { RayTracer, type SliceShape } from './trace.ts';

export interface Measurement { line: Float32Array; fewestPhotons: number }

export interface ScannerOptions { views: number; mas: number; noise: boolean; waterCorrection: boolean; seed?: number }

const PHOTONS_PER_MAS = 3e6;
const ELECTRONIC_NOISE = 12;
export const SUB_RAYS = [-0.25, 0.25];

export const photonsPerRay = (mas: number, views: number) => (PHOTONS_PER_MAS * mas) / views;

export function viewAngle(view: number, views: number): number {
  return (2 * Math.PI * view) / views;
}

export const detectorOffset = (i: number) => (i - (GEOMETRY.detectors - 1) / 2) * GEOMETRY.pitch;

export function createScanner(slice: SliceShape[], spectrum: Spectrum, options: ScannerOptions): (view: number) => Measurement {
  const { sourceDistance: D, detectors } = GEOMETRY;
  const tracer = new RayTracer(slice);
  const correct = options.waterCorrection ? waterCorrector(spectrum) : (x: number) => x;
  const photons = photonsPerRay(options.mas, options.views);
  const random = mulberry32(options.seed ?? 1);
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

  return (view) => {
    const angle = viewAngle(view, options.views);
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const line = new Float32Array(detectors);
    let fewest = Infinity;
    for (let i = 0; i < detectors; i++) {
      let fraction = 0;
      for (const shift of SUB_RAYS) {
        const u = detectorOffset(i) + shift * GEOMETRY.pitch;
        const norm = Math.hypot(u, D);
        const lengths = tracer.trace(D * s, -D * c, (u * c - D * s) / norm, (u * s + D * c) / norm);
        lengths[AIR] = 0;
        fraction += transmission(spectrum, lengths) / SUB_RAYS.length;
      }
      fewest = Math.min(fewest, fraction * photons);
      if (options.noise) {
        const expected = fraction * photons;
        const counted = expected + normal() * Math.sqrt(expected + ELECTRONIC_NOISE ** 2);
        fraction = Math.max(counted, 0.5) / photons;
      }
      line[i] = correct(-Math.log(fraction));
    }
    return { line, fewestPhotons: fewest };
  };
}
