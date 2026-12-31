import { loadAnatomy } from '../../body/load.ts';
import type { PelvisState } from '../../body/model/presets.ts';
import { titaniumSkeleton, type Sex } from '../../body/model/anatomy.ts';
import { runScan, type ScanProgress, type ScanResult } from '../model/scan.ts';
import { DEFAULT_SCAN, type Geometry, type ScanSettings } from '../model/settings.ts';

export interface ScanRequest { id: number; sex: Sex; pelvis: PelvisState; titanium: boolean; arms: boolean; settings: ScanSettings }
export interface ScanMessage {
  id: number; phase: 'scanning' | 'solving' | 'done'; view: number; iteration: number; size: number; geometry: Geometry; counts: Float32Array;
  hounsfield: Float32Array; sinogram: Float32Array; result: Omit<ScanResult, 'sinogram' | 'hounsfield'> | null;
}
/** What a normal scan gives at the same height, with real bones and the arms out of the way, to compare with. */
export interface NormalMessage { id: number; z: number; normal: Pick<ScanResult, 'quality' | 'grain' | 'absorbed' | 'fewestPhotons' | 'meanKev'> & { measurements: number } }

let current = 0;
const normals = new Map<string, NormalMessage['normal']>();

const flatten = (rows: Float32Array[]) => {
  const out = new Float32Array(rows.length * (rows[0]?.length ?? 0));
  rows.forEach((r, i) => out.set(r, i * r.length));
  return out;
};

self.onmessage = async (e: MessageEvent<ScanRequest>) => {
  const { id, sex, pelvis, titanium, arms, settings } = e.data;
  current = id;
  const anatomy = await loadAnatomy(sex, pelvis);
  if (current !== id) return;
  /** Goes through a scan in small steps, so that a newer request can stop it. */
  const play = (run: ReturnType<typeof runScan>, each: (value: ScanProgress & { sinogram: Float32Array[] }, result: ScanResult | null) => void) => {
    const advance = () => {
      if (current !== id) return;
      const step = run.next();
      each(step.value, step.done ? step.value : null);
      if (!step.done) setTimeout(advance);
    };
    advance();
  };
  const key = [sex, pelvis, settings.z].join();
  const compare = (r: ScanResult) => {
    normals.set(key, { quality: r.quality, grain: r.grain, absorbed: r.absorbed, fewestPhotons: r.fewestPhotons, meanKev: r.meanKev, measurements: r.view * r.geometry.detectors });
    tell();
  };
  const tell = () => (self as unknown as Worker).postMessage({ id, z: settings.z, normal: normals.get(key)! } satisfies NormalMessage);
  const usual: ScanSettings = { ...DEFAULT_SCAN, z: settings.z };
  const isNormal = !titanium && !arms && (Object.keys(usual) as (keyof ScanSettings)[]).every((k) => usual[k] === settings[k]);

  play(runScan(titanium ? titaniumSkeleton(anatomy) : anatomy, settings, undefined, arms), (value, result) => {
    const { hounsfield, sinogram, ...rest } = value;
    const flat = flatten(sinogram);
    if (result && isNormal) compare(result);
    const message: ScanMessage = {
      id, phase: value.phase, view: value.view, iteration: value.iteration, size: value.size, geometry: value.geometry, counts: value.counts, hounsfield, sinogram: flat, result: result ? (rest as ScanMessage['result']) : null,
    };
    (self as unknown as Worker).postMessage(message, [hounsfield.buffer, flat.buffer]);
    if (!result || isNormal) return;
    if (normals.has(key)) tell();
    else play(runScan(anatomy, usual), (_, normal) => { if (normal) compare(normal); });
  });
};
