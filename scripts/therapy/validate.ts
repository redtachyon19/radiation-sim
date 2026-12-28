import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { beamFrame, squareAperture, type Modality } from '../../src/therapy/model/beam.ts';
import { CASES, buildPatient, isInside, type CaseId, type Patient } from '../../src/therapy/model/cases.ts';
import * as P from '../../src/therapy/model/plan.ts';
import { rangeFromEnergy, massStopping } from '../../src/therapy/model/proton.ts';
import type { Sex } from '../../src/body/model/anatomy.ts';
import { anatomy, female } from '../body/read.ts';
import { WATER } from '../../src/body/model/materials.ts';
import pstar from '../../tests/therapy/fixtures/pstar_water.json' with { type: 'json' };

const BODIES = { male: anatomy, female };
interface Job { kind: 'tank' | 'case'; sex: Sex; id: CaseId; modality: Modality; histories: number; seed: number }

const TANK = 'tank';
const prepare = (p: Patient, job: Job): P.PreparedBeam[] => (job.kind === TANK
  ? [{ frame: beamFrame(0, [0, -5, 0], 100), aperture: squareAperture(10), spots: null }]
  : p.case.beams[job.modality].map((b) => P.prepareBeam(p, job.modality, b.angle, P.DEFAULT_MARGIN[job.modality])));

function factors(p: Patient, job: Job, beams: P.PreparedBeam[]) {
  const doses = beams.map((b) => P.fastDose(p.volume, b));
  const f = job.kind === TANK ? [1] : P.beamFactors(p, doses, p.case.beams[job.modality], p.case.prescription);
  return { f, fast: P.combine(doses, f, p.volume.material.length) };
}

if (!isMainThread) {
  const job = workerData as Job;
  const p = buildPatient(BODIES[job.sex], job.id);
  const beams = prepare(p, job);
  const { f } = factors(p, job, beams);
  const doses = beams.map((b, i) => P.monteCarloDose(p.volume, b, job.histories, 1000 * job.seed + i));
  parentPort!.postMessage(P.combine(doses, f, p.volume.material.length));
} else {
  const threads = cpus().length;
  const pending: (() => void)[] = [];
  let free = threads;
  const submit = (job: Job) => new Promise<Float32Array>((resolve, reject) => {
    const go = () => {
      free--;
      const w = new Worker(new URL(import.meta.url), { workerData: job });
      w.once('message', (d: Float32Array) => { free++; resolve(d); pending.shift()?.(); });
      w.once('error', reject);
    };
    if (free > 0) go(); else pending.push(go);
  });
  const halves = (job: Omit<Job, 'seed'>) => Promise.all([1, 2].map((seed) => submit({ ...job, seed })));
  const round = (x: number, n = 3) => +x.toPrecision(n);

  const tank = async () => {
    const job: Job = { kind: 'tank', sex: 'male', id: 'water', modality: 'photon', histories: 3_000_000, seed: 0 };
    const p = buildPatient(anatomy, 'water');
    const { fast } = factors(p, job, prepare(p, job));
    const [a, b] = await halves(job);
    const { nx, ny } = p.volume.grid;
    const central = (d: ArrayLike<number>, j: number) => {
      let sum = 0;
      for (let k = 34; k <= 40; k++) for (let i = 34; i <= 40; i++) sum += d[i + nx * (j + ny * k)];
      return sum / 49;
    };
    const mc = a.map((v, i) => (v + b[i]) / 2);
    const curve = Array.from({ length: ny }, (_, j) => central(mc, j));
    const top = curve.slice(2, 6).reduce((s, v) => s + v, 0) / 4;
    const at = (d: ArrayLike<number>, depth: number) => {
      const x = depth / 0.4 - 0.5;
      const j = Math.floor(x);
      return (100 * (central(d, j) + (x - j) * (central(d, j + 1) - central(d, j)))) / top;
    };
    return [1.5, 5, 10, 15, 20, 25].map((depth) => ({ depthCm: depth, fast: round(at(fast, depth)), monteCarlo: round(at(mc, depth)) }));
  };

  const compare = async (sex: Sex, id: CaseId, modality: Modality) => {
    const p = buildPatient(BODIES[sex], id);
    const count = p.case.beams[modality].length;
    const job = { kind: 'case' as const, sex, id, modality, histories: Math.round((modality === 'photon' ? 5_600_000 : 560_000) / count) };
    const beams = prepare(p, { ...job, seed: 0 });
    const { fast } = factors(p, { ...job, seed: 0 }, beams);
    const [a, b] = await halves(job);
    const mc = a.map((v, i) => (v + b[i]) / 2);
    const { prescription } = p.case;
    let [n, noise, total] = [0, 0, 0];
    mc.forEach((v, i) => {
      if (v < 0.5 * prescription || !isInside(p.volume, i)) return;
      n++;
      noise += (a[i] - b[i]) ** 2 / 4;
      total += (v - fast[i]) ** 2;
    });
    const agreement = P.compareDoses(p.volume, mc, fast, prescription);
    return {
      sex, case: id, modality, passingPercent: round(agreement.passing), noisePercent: round((100 * Math.sqrt(noise / n)) / prescription),
      engineDifferencePercent: round((100 * Math.sqrt(Math.max(0, total - noise) / n)) / prescription),
      targetMeanRatio: round(P.meanOver(fast, p.target) / P.meanOver(mc, p.target), 4),
    };
  };

  const tasks = [...CASES.male.map((c) => ['male', c.id] as const), ['female', 'breast'] as const, ['female', 'cervix'] as const]
    .flatMap(([sex, id]) => (['photon', 'proton'] as const).map((m) => compare(sex, id, m)));
  const [depthDose, ...cases] = await Promise.all([tank(), ...tasks]);
  const ranges = [70, 100, 150, 200, 230].map((mev) => {
    const i = pstar.mev.findIndex((e) => e >= mev);
    const f = (mev - pstar.mev[i - 1]) / (pstar.mev[i] - pstar.mev[i - 1]);
    const nist = pstar.range[i - 1] + f * (pstar.range[i] - pstar.range[i - 1]);
    return { mev, rangeCm: round(rangeFromEnergy(mev), 4), nistCm: round(nist, 4) };
  });
  const stopping = Math.max(...pstar.mev.map((e, i) => (e < 5 ? 0 : Math.abs(massStopping(WATER, e) / pstar.stopping[i] - 1))));
  const out = { depthDose, ranges, worstStoppingErrorPercent: round(100 * stopping, 2), cases };
  writeFileSync(new URL('../../results/therapy.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
  console.log(JSON.stringify(out));
}
