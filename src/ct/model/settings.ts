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

export const IMPLANT_HEIGHT = 84;

export const GEOMETRY = { sourceDistance: 57, detectors: 640, pitch: 0.088, fieldOfView: 50 };

export const DEFAULT_SCAN: ScanSettings = {
  z: 123.5, kvp: 120, mas: 200, views: 720, method: 'fbp', filter: 'hann', iterations: 8, smoothing: 0.3,
  noise: true, waterCorrection: true, implant: false,
};

export interface Preset { id: string; name: string; note: string; window: WindowName; settings: Partial<ScanSettings> }

export const WINDOWS = {
  soft: { name: 'Soft tissue', center: 40, width: 400 },
  lung: { name: 'Lung', center: -500, width: 1500 },
  bone: { name: 'Bone', center: 400, width: 1800 },
  brain: { name: 'Brain', center: 35, width: 120 },
} as const;
export type WindowName = keyof typeof WINDOWS;

export const PRESETS: Preset[] = [
  { id: 'chest', name: 'Chest', note: 'Heart, lungs and ribs in one good scan. Start here.', window: 'soft', settings: {} },
  { id: 'head', name: 'Head', note: 'Brain fluid and tissue differ by about 40 units, so the window is narrow.', window: 'brain', settings: { z: 158, mas: 400 } },
  { id: 'few-views', name: 'Too few angles', note: 'Only 60 angles. Streaks fan out from every sharp edge.', window: 'soft', settings: { views: 60 } },
  { id: 'few-views-iterative', name: 'Few angles, iterative', note: 'The same 60 angles, solved by repeated correction instead of a formula.', window: 'soft', settings: { views: 60, method: 'iterative', iterations: 12 } },
  { id: 'low-dose', name: 'Low dose', note: 'A twentieth of the X-rays. Grain appears, worst through the shoulders.', window: 'soft', settings: { mas: 10, z: 135 } },
  { id: 'implant', name: 'Metal hip', note: 'Titanium blocks so many X-rays that dark bands form around it.', window: 'soft', settings: { z: IMPLANT_HEIGHT, mas: 400, implant: true } },
];
export const presetSettings = (p: Preset): ScanSettings => ({ ...DEFAULT_SCAN, ...p.settings });
