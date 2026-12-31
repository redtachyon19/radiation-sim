import { AIR } from '../../body/model/materials.ts';
import { mulberry32 } from '../../shared/random.ts';
import { GEOMETRY, type Geometry } from './settings.ts';
import { transmission, waterCorrector, type Spectrum } from './spectrum.ts';
import type { Slice } from './trace.ts';

export interface Measurement {
  line: Float32Array;
  /** The part of the line that is only chance: how far it is from the line without noise. */
  chance: Float32Array;
  fewestPhotons: number;
  /** Photons counted by each detector. */
  counts: Float32Array;
  /** Energy left in the body, in photons of average energy. */
  absorbed: number;
  /** Energy that came through the body, for each photon energy. */
  through: Float64Array;
}

export interface ScannerOptions { views: number; mas: number; noise: boolean; waterCorrection: boolean; seed?: number }

const PHOTONS_PER_MAS = 3e6;
const ELECTRONIC_NOISE = 12;
export const SUB_RAYS = [-0.25, 0.25];

export const photonsPerRay = (mas: number, views: number) => (PHOTONS_PER_MAS * mas) / views;

export function viewAngle(view: number, views: number): number {
  return (2 * Math.PI * view) / views;
}

export const detectorOffset = (i: number, g: Geometry = GEOMETRY) => (i - (g.detectors - 1) / 2) * g.pitch;

export function createScanner(slice: Slice, spectrum: Spectrum, options: ScannerOptions, g: Geometry = GEOMETRY): (view: number) => Measurement {
  const { sourceDistance: D, detectors, pitch } = g;
  const correct = options.waterCorrection ? waterCorrector(spectrum) : (x: number) => x;
  const photons = photonsPerRay(options.mas, options.views);
  const random = mulberry32(options.seed ?? 1);
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

  return (view) => {
    const angle = viewAngle(view, options.views);
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const line = new Float32Array(detectors);
    const chance = new Float32Array(detectors);
    const counts = new Float32Array(detectors);
    const through = new Float64Array(spectrum.kev.length);
    let [fewest, absorbed] = [Infinity, 0];
    for (let i = 0; i < detectors; i++) {
      let fraction = 0;
      for (const shift of SUB_RAYS) {
        const u = detectorOffset(i, g) + shift * pitch;
        const norm = Math.hypot(u, D);
        const lengths = slice.trace(D * s, -D * c, (u * c - D * s) / norm, (u * s + D * c) / norm);
        lengths[AIR] = 0;
        fraction += transmission(spectrum, lengths, lengths.some((l) => l > 0) ? through : undefined) / SUB_RAYS.length;
      }
      fewest = Math.min(fewest, fraction * photons);
      absorbed += (1 - fraction) * photons;
      const exact = fraction;
      if (options.noise) {
        const expected = fraction * photons;
        const counted = expected + normal() * Math.sqrt(expected + ELECTRONIC_NOISE ** 2);
        fraction = Math.max(counted, 0.5) / photons;
      }
      counts[i] = fraction * photons;
      line[i] = correct(-Math.log(fraction));
      if (options.noise) chance[i] = line[i] - correct(-Math.log(exact));
    }
    return { line, chance, fewestPhotons: fewest, counts, absorbed, through };
  };
}
