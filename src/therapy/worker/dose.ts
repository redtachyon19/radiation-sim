import { loadAnatomy } from '../../body/load.ts';
import type { Sex } from '../../body/model/anatomy.ts';
import { AIR } from '../../body/model/materials.ts';
import type { Modality } from '../model/beam.ts';
import { buildPatient, type CaseId, type Patient } from '../model/cases.ts';
import { beamFactors, bodyDose, combine, compareDoses, fastDose, hotSpot, meanOver, prepareBeam, summarize } from '../model/plan.ts';
import type { AssessReply, AssessRequest, PlanReply, PlanRequest, PlanSide } from './protocol.ts';

let patient: Patient | null = null;
const cache = new Map<string, Float32Array>();
let waiting: PlanRequest | null = null;
let scheduled = false;

const load = async (sex: Sex, id: CaseId): Promise<Patient> => {
  const anatomy = await loadAnatomy(sex);
  if (patient?.case.id !== id || patient.sex !== sex) { patient = buildPatient(anatomy, id); cache.clear(); }
  return patient!;
};

const HALF = 20;
const STEP = 0.4;
const distance = Float32Array.from({ length: (2 * HALF) / STEP + 1 }, (_, i) => i * STEP - HALF);

function alongBeam(p: Patient, dose: Float32Array, modality: Modality, angle: number, margin: number): Float32Array {
  const { frame } = prepareBeam(p, modality, angle, margin);
  const { grid: g } = p.volume;
  const scale = 100 / (meanOver(dose, p.target) || 1);
  return distance.map((s) => {
    const [a, b, c] = [0, 1, 2].map((i) => Math.floor((frame.isocenter[i] + s * frame.axis[i] - [g.x0, g.y0, g.z0][i]) / g.d));
    const v = a + g.nx * (b + g.ny * c);
    return a >= 0 && b >= 0 && c >= 0 && a < g.nx && b < g.ny && c < g.nz && p.volume.material[v] !== AIR ? scale * dose[v] : NaN;
  });
}

function solve(p: Patient, r: PlanRequest, modality: Modality): PlanSide & { dose: Float32Array; factors: number[] } {
  const beams = r.beams[modality];
  const margin = r.margins[modality];
  const doses = beams.map((b) => {
    const key = `${modality}:${b.angle}:${margin}`;
    let dose = cache.get(key);
    if (!dose) {
      dose = fastDose(p.volume, prepareBeam(p, modality, b.angle, margin));
      if (cache.size > 24) cache.delete(cache.keys().next().value!);
      cache.set(key, dose);
    }
    return dose;
  });
  const factors = beamFactors(p, doses, beams, p.case.prescription);
  const dose = combine(doses, factors, p.volume.material.length);
  return {
    dose, factors, structures: summarize(p, dose, p.case.prescription), bodyDose: bodyDose(p, dose), hotSpot: hotSpot(p, dose),
    along: beams.length ? alongBeam(p, doses[0], modality, beams[0].angle, margin) : new Float32Array(distance.length),
  };
}

async function plan(r: PlanRequest): Promise<void> {
  const p = await load(r.sex, r.case);
  const start = performance.now();
  const photon = solve(p, r, 'photon');
  const proton = solve(p, r, 'proton');
  const chosen = r.modality === 'photon' ? photon : proton;
  const strip = ({ structures, bodyDose: total, hotSpot: hottest, along }: PlanSide): PlanSide => ({ structures, bodyDose: total, hotSpot: hottest, along });
  const reply: PlanReply = {
    kind: 'plan', id: r.id, dose: chosen.dose, factors: chosen.factors, sides: { photon: strip(photon), proton: strip(proton) }, distance,
    milliseconds: performance.now() - start,
  };
  postMessage(reply);
}

self.onmessage = async (e: MessageEvent<PlanRequest | AssessRequest>) => {
  const m = e.data;
  if ('kind' in m) {
    const p = await load(m.sex, m.case);
    const reply: AssessReply = {
      kind: 'assess', id: m.id, agreement: compareDoses(p.volume, m.monteCarlo, m.fast, p.case.prescription), structures: summarize(p, m.monteCarlo, p.case.prescription),
      hotSpot: hotSpot(p, m.monteCarlo),
    };
    postMessage(reply);
    return;
  }
  waiting = m;
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => { scheduled = false; const r = waiting; waiting = null; if (r) plan(r); });
};
