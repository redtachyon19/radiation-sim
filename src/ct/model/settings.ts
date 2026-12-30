import type { Sex } from '../../body/model/anatomy.ts';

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
  implant: boolean;
}

type Level = 'chest' | 'head' | 'shoulders' | 'pelvis' | 'hip';
const LEVELS: Record<Sex, Partial<Record<Level, number>> & { hip: number }> = {
  female: { chest: 139.1, head: 171.4, shoulders: 148, pelvis: 95.6, hip: 95.4 },
  male: { pelvis: 88.9, hip: 91.4 },
};
export const hipHeight = (sex: Sex) => LEVELS[sex].hip;

export const GEOMETRY = { sourceDistance: 57, detectors: 640, pitch: 0.088, fieldOfView: 50 };

export const DEFAULT_SCAN: ScanSettings = {
  z: LEVELS.female.chest!, kvp: 120, mas: 200, views: 720, method: 'fbp', filter: 'hann', iterations: 8, smoothing: 0.3,
  noise: true, waterCorrection: true, implant: false,
};

export interface Preset { id: string; name: string; note: string; window: WindowName; level: Level; settings: Partial<ScanSettings> }

export const WINDOWS = {
  soft: { name: 'Soft tissue', center: 40, width: 400 },
  lung: { name: 'Lung', center: -500, width: 1500 },
  bone: { name: 'Bone', center: 400, width: 1800 },
  brain: { name: 'Brain', center: 35, width: 120 },
} as const;
export type WindowName = keyof typeof WINDOWS;

export const PRESETS: Preset[] = [
  { id: 'chest', name: 'Chest', note: 'Heart, lungs and ribs in one good scan. Start here.', window: 'soft', level: 'chest', settings: {} },
  { id: 'pelvis', name: 'Pelvis', note: 'Hip joints, bladder and rectum, with bone on both sides.', window: 'soft', level: 'pelvis', settings: {} },
  { id: 'head', name: 'Head', note: 'Brain fluid and tissue differ by about 40 units, so the window is narrow.', window: 'brain', level: 'head', settings: { mas: 400 } },
  { id: 'few-views', name: 'Too few angles', note: 'Only 60 angles. Streaks fan out from every sharp edge.', window: 'soft', level: 'chest', settings: { views: 60 } },
  { id: 'few-views-iterative', name: 'Few angles, iterative', note: 'The same 60 angles, solved by repeated correction instead of a formula.', window: 'soft', level: 'chest', settings: { views: 60, method: 'iterative', iterations: 12 } },
  { id: 'low-dose', name: 'Low dose', note: 'A twentieth of the X-rays. Grain appears, worst where the body is widest.', window: 'soft', level: 'shoulders', settings: { mas: 10 } },
  { id: 'implant', name: 'Metal hip', note: 'Titanium blocks so many X-rays that dark bands form around it.', window: 'soft', level: 'hip', settings: { mas: 400, implant: true } },
];
/** What can be scanned in a body, with the one to start with first. Experiments that work anywhere move to the pelvis if that is all there is. */
export const presetsFor = (sex: Sex): Preset[] => PRESETS.filter((p) => LEVELS[sex][p.level] || !['chest', 'head'].includes(p.id));
export const presetSettings = (p: Preset, sex: Sex = 'female'): ScanSettings => ({ ...DEFAULT_SCAN, z: LEVELS[sex][p.level] ?? LEVELS[sex].pelvis!, ...p.settings });
