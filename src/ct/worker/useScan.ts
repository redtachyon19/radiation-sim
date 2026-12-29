import { useEffect, useRef, useState } from 'react';
import type { Sex } from '../../body/model/anatomy.ts';
import type { ScanSettings } from '../model/settings.ts';
import type { ScanMessage, ScanRequest } from './worker.ts';

export function useScan(sex: Sex, settings: ScanSettings): { scan: ScanMessage | null; again: () => void } {
  const worker = useRef<Worker | null>(null);
  const id = useRef(0);
  const [scan, setScan] = useState<ScanMessage | null>(null);
  const [run, setRun] = useState(0);
  useEffect(() => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<ScanMessage>) => { if (e.data.id === id.current) setScan(e.data); };
    worker.current = w;
    return () => w.terminate();
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => worker.current?.postMessage({ id: ++id.current, sex, settings } satisfies ScanRequest), 200);
    return () => clearTimeout(timer);
  }, [sex, settings, run]);
  return { scan, again: () => setRun((n) => n + 1) };
}

export const scanProgress = (scan: ScanMessage | null, s: ScanSettings) =>
  (!scan ? 0 : scan.phase === 'scanning' ? scan.view / s.views : scan.phase === 'solving' ? scan.iteration / s.iterations : 1);
export const scanStatus = (scan: ScanMessage | null, s: ScanSettings) =>
  (!scan ? 'Starting…' : scan.phase === 'scanning' ? `Scanning: ${scan.view} of ${s.views} angles` : scan.phase === 'solving' ? `Solving: round ${scan.iteration} of ${s.iterations}` : 'Scan complete');
