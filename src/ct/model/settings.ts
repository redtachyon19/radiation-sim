import type { Sex } from '../../body/model/anatomy.ts';
import type { MaterialName } from '../../body/model/materials.ts';

export type FilterName = 'ramp' | 'shepp-logan' | 'hann' | 'none';
export type Method = 'fbp' | 'iterative';

export interface ScanSettings {
  z: number;
  kvp: number;
  mas: number;
  views: number;
  method: Method;
  filter: FilterName;
  iterations: number;
  smoothing: number;
  noise: boolean;
  waterCorrection: boolean;
}

/** Where the scan line starts, in cm above the soles: her chest and his hips. */
export const START: Record<Sex, number> = { female: 139.1, male: 88.9 };

export interface Geometry { sourceDistance: number; detectors: number; pitch: number; fieldOfView: number }
export const GEOMETRY: Geometry = { sourceDistance: 57, detectors: 640, pitch: 0.088, fieldOfView: 50 };
/** With her arms down she is 67 cm wide, so the detector and the image have to be wider too. The same number of pixels then covers more, so the image is a little coarser. */
export const WIDE: Geometry = { ...GEOMETRY, detectors: 1024, fieldOfView: 70 };

export const DEFAULT_SCAN: ScanSettings = {
  z: START.female, kvp: 120, mas: 200, views: 720, method: 'fbp', filter: 'hann', iterations: 8, smoothing: 0.3,
  noise: true, waterCorrection: true,
};

export interface Preset { id: string; name: string; note: string; settings: Partial<ScanSettings> }

/** How brightness is spread over the CT numbers of a finished scan. `only` names the tissue a slice needs for it to be of use. */
export interface Contrast { name: string; center: number; width: number; note: string; only?: MaterialName }
export const WINDOWS = {
  soft: { name: 'Soft tissue', center: 40, width: 400, note: 'Organs stand out. Air goes black and bone goes white.' },
  lung: { name: 'Lung', center: -500, width: 1500, note: 'Detail inside the lungs appears. Everything else goes nearly white.', only: 'lung' },
  bone: { name: 'Bone', center: 400, width: 1800, note: 'Detail inside bone appears. Organs all look alike.' },
  brain: { name: 'Brain', center: 35, width: 120, note: 'Tiny differences inside the brain appear.', only: 'brain' },
} as const satisfies Record<string, Contrast>;
/** How bright a CT number is drawn, from 0 for black to 1 for white. */
export const brightness = (hu: number, { center, width }: Contrast) => Math.max(0, Math.min(1, (hu - center) / width + 0.5));
export type WindowName = keyof typeof WINDOWS;

/** Ways to scan. Where to scan is up to the line on the body. */
export const PRESETS: Preset[] = [
  { id: 'normal', name: 'Normal scan', note: 'Enough X-rays and angles for a clear picture. These are the usual settings.', settings: {} },
  { id: 'few-views', name: 'Too few angles', note: 'Only 60 angles. Streaks fan out from every sharp edge.', settings: { views: 60 } },
  { id: 'few-views-iterative', name: 'Few angles, iterative', note: 'The same 60 angles, solved by repeated correction instead of a formula.', settings: { views: 60, method: 'iterative', iterations: 12 } },
  { id: 'low-dose', name: 'Low dose', note: 'A twentieth of the X-rays. Grain appears, worst where the body is widest.', settings: { mas: 10 } },
  { id: 'no-filter', name: 'No filter', note: 'The measurements are smeared back without sharpening, so the image is a blur. Its brightness has no true scale.', settings: { filter: 'none' } },
  { id: 'no-hardening', name: 'No hardening correction', note: 'Soft X-rays are absorbed first. Uncorrected, thick parts look darker than they are.', settings: { waterCorrection: false } },
];
export const presetSettings = (p: Preset, sex: Sex = 'female', z = START[sex]): ScanSettings => ({ ...DEFAULT_SCAN, z, ...p.settings });
