import type { Sex, TumorSite } from '../../body/model/anatomy.ts';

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
  tumor: TumorSite | null;
}

const LEVELS: Record<Sex, { chest: number; head: number; shoulders: number; hip: number }> = {
  male: { chest: 128.8, head: 164.8, shoulders: 140.8, hip: 87.6 },
  female: { chest: 120.2, head: 152.7, shoulders: 129.9, hip: 82.5 },
};
export const hipHeight = (sex: Sex) => LEVELS[sex].hip;

export const GEOMETRY = { sourceDistance: 57, detectors: 640, pitch: 0.088, fieldOfView: 50 };

export const DEFAULT_SCAN: ScanSettings = {
  z: LEVELS.male.chest, kvp: 120, mas: 200, views: 720, method: 'fbp', filter: 'hann', iterations: 8, smoothing: 0.3,
  noise: true, waterCorrection: true, implant: false, tumor: 'lung',
};

export interface Preset { id: string; name: string; note: string; window: WindowName; level?: 'head' | 'shoulders' | 'hip'; settings: Partial<ScanSettings> }

export const WINDOWS = {
  soft: { name: 'Soft tissue', center: 40, width: 400 },
  lung: { name: 'Lung', center: -500, width: 1500 },
  bone: { name: 'Bone', center: 400, width: 1800 },
  brain: { name: 'Brain', center: 35, width: 120 },
} as const;
export type WindowName = keyof typeof WINDOWS;

export const PRESETS: Preset[] = [
  { id: 'chest', name: 'Chest', note: 'Heart, lungs and ribs in one good scan. Start here.', window: 'soft', settings: {} },
  { id: 'head', name: 'Head', note: 'Brain fluid and tissue differ by about 40 units, so the window is narrow.', window: 'brain', level: 'head', settings: { mas: 400 } },
  { id: 'few-views', name: 'Too few angles', note: 'Only 60 angles. Streaks fan out from every sharp edge.', window: 'soft', settings: { views: 60 } },
  { id: 'few-views-iterative', name: 'Few angles, iterative', note: 'The same 60 angles, solved by repeated correction instead of a formula.', window: 'soft', settings: { views: 60, method: 'iterative', iterations: 12 } },
  { id: 'low-dose', name: 'Low dose', note: 'A twentieth of the X-rays. Grain appears, worst through the shoulders.', window: 'soft', level: 'shoulders', settings: { mas: 10 } },
  { id: 'implant', name: 'Metal hip', note: 'Titanium blocks so many X-rays that dark bands form around it.', window: 'soft', level: 'hip', settings: { mas: 400, implant: true } },
];
export const presetSettings = (p: Preset, sex: Sex = 'male'): ScanSettings => ({ ...DEFAULT_SCAN, z: LEVELS[sex][p.level ?? 'chest'], ...p.settings });
