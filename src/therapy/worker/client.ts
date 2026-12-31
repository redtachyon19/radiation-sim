import { useCallback, useEffect, useRef, useState } from 'react';
import { caseById } from '../model/cases.ts';
import type { AssessReply, AssessRequest, BatchReply, BatchRequest, PlanReply, PlanRequest } from './protocol.ts';

export const TARGET_NOISE = 3;
const HISTORIES = { photon: 200_000, proton: 20_000 };
const MAX_BATCHES = 160;

export interface MonteCarloState {
  running: boolean; batches: number; particles: number; noise: number | null; dose: Float32Array | null; assessment: AssessReply | null;
}
export type Treatment = PlanReply & { request: Omit<PlanRequest, 'id'> };
const IDLE: MonteCarloState = { running: false, batches: 0, particles: 0, noise: null, dose: null, assessment: null };

export function useTreatment(request: Omit<PlanRequest, 'id'>) {
  const worker = useRef<Worker | null>(null);
  const pool = useRef<Worker[]>([]);
  const count = useRef(0);
  const run = useRef(0);
  const [plan, setPlan] = useState<Treatment | null>(null);
  const [monteCarlo, setMonteCarlo] = useState<MonteCarloState>(IDLE);
  const sent = useRef(new Map<number, Omit<PlanRequest, 'id'>>());

  const stop = useCallback(() => {
    run.current++;
    pool.current.forEach((w) => w.terminate());
    pool.current = [];
    setMonteCarlo((s) => ({ ...s, running: false }));
  }, []);

  useEffect(() => {
    const w = new Worker(new URL('./dose.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<PlanReply | AssessReply>) => {
      const m = e.data;
      if (m.kind === 'plan') {
        const r = sent.current.get(m.id);
        for (const k of sent.current.keys()) if (k <= m.id) sent.current.delete(k);
        if (r) setPlan({ ...m, request: r });
      } else if (m.id === run.current) setMonteCarlo((s) => ({ ...s, assessment: m }));
    };
    worker.current = w;
    return () => { w.terminate(); pool.current.forEach((p) => p.terminate()); pool.current = []; };
  }, []);

  useEffect(() => {
    stop();
    setMonteCarlo(IDLE);
    sent.current.set(++count.current, request);
    worker.current?.postMessage({ ...request, id: count.current } satisfies PlanRequest);
  }, [request, stop]);

  const start = () => {
    if (!plan) return;
    stop();
    const mine = ++run.current;
    const { modality, beams, margins, sex, case: id, pelvis, titanium } = plan.request;
    const choice = { sex, case: id, pelvis, titanium };
    const length = plan.dose.length;
    const sum = new Float64Array(length);
    const squares = new Float64Array(length);
    let batches = 0;
    let seed = 0;
    const lit = plan.factors.filter((f) => f > 0).length;
    const high = Uint32Array.from([...plan.dose.keys()].filter((v) => plan.dose[v] > 0.5 * caseById(sex, id).prescription));
    setMonteCarlo({ ...IDLE, running: true });
    const next = (w: Worker) => w.postMessage({
      run: mine, ...choice, modality, beams: beams[modality], margin: margins[modality], factors: plan.factors, histories: HISTORIES[modality], seed: ++seed,
    } satisfies BatchRequest);
    pool.current = Array.from({ length: Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1)) }, () => {
      const w = new Worker(new URL('./montecarlo.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<BatchReply>) => {
        if (e.data.run !== run.current) return;
        const { dose } = e.data;
        for (let v = 0; v < length; v++) { sum[v] += dose[v]; squares[v] += dose[v] ** 2; }
        batches++;
        let noise: number | null = null;
        if (batches > 3) {
          let relative = 0;
          for (const v of high) {
            const mean = sum[v] / batches;
            relative += Math.max(0, squares[v] / batches - mean * mean) / (batches - 1) / (mean * mean || 1);
          }
          noise = 100 * Math.sqrt(relative / Math.max(1, high.length));
        }
        const finished = batches >= MAX_BATCHES || (noise != null && noise < TARGET_NOISE);
        const mean = Float32Array.from(sum, (x) => x / batches);
        setMonteCarlo((s) => ({ ...s, running: !finished, batches, noise, dose: mean, particles: batches * HISTORIES[modality] * lit }));
        if (finished) {
          pool.current.forEach((p) => p.terminate());
          pool.current = [];
          worker.current?.postMessage({ kind: 'assess', id: mine, monteCarlo: mean, fast: plan.dose, ...choice } satisfies AssessRequest);
        } else next(w);
      };
      next(w);
      return w;
    });
  };
  return { plan, monteCarlo, start, stop };
}
