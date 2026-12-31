import { loadAnatomy } from '../../body/load.ts';
import type { PelvisState } from '../../body/model/presets.ts';
import type { Sex } from '../../body/model/anatomy.ts';
import { runScan, type ScanResult } from '../model/scan.ts';
import type { ScanSettings } from '../model/settings.ts';

export interface ScanRequest { id: number; sex: Sex; pelvis: PelvisState; settings: ScanSettings }
export interface ScanMessage {
  id: number; phase: 'scanning' | 'solving' | 'done'; view: number; iteration: number; size: number;
  hounsfield: Float32Array; sinogram: Float32Array; result: Omit<ScanResult, 'sinogram' | 'hounsfield'> | null;
}

let current = 0;

const flatten = (rows: Float32Array[]) => {
  const out = new Float32Array(rows.length * (rows[0]?.length ?? 0));
  rows.forEach((r, i) => out.set(r, i * r.length));
  return out;
};

self.onmessage = async (e: MessageEvent<ScanRequest>) => {
  const { id, sex, pelvis, settings } = e.data;
  current = id;
  const anatomy = await loadAnatomy(sex, pelvis);
  if (current !== id) return;
  const run = runScan(anatomy, settings);
  const advance = () => {
    if (current !== id) return;
    const { value, done } = run.next();
    const { hounsfield, sinogram, ...rest } = value;
    const flat = flatten(sinogram);
    const message: ScanMessage = {
      id, phase: value.phase, view: value.view, iteration: value.iteration, size: value.size, hounsfield, sinogram: flat, result: done ? (rest as ScanMessage['result']) : null,
    };
    (self as unknown as Worker).postMessage(message, [hounsfield.buffer, flat.buffer]);
    if (!done) setTimeout(advance);
  };
  advance();
};
