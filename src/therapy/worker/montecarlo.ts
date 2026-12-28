import { loadAnatomy } from '../../body/load.ts';
import { buildPatient, type Patient } from '../model/cases.ts';
import { combine, monteCarloDose, prepareBeam } from '../model/plan.ts';
import type { BatchReply, BatchRequest } from './protocol.ts';

let patient: Patient | null = null;

self.onmessage = async (e: MessageEvent<BatchRequest>) => {
  const r = e.data;
  const anatomy = await loadAnatomy(r.sex);
  if (patient?.case.id !== r.case || patient.sex !== r.sex) patient = buildPatient(anatomy, r.case);
  const p = patient!;
  const doses = r.beams.map((b, i) => (r.factors[i] > 0
    ? monteCarloDose(p.volume, prepareBeam(p, r.modality, b.angle, r.margin), r.histories, r.seed * 31 + i)
    : new Float32Array(p.volume.material.length)));
  const reply: BatchReply = { run: r.run, dose: combine(doses, r.factors, p.volume.material.length) };
  (self as unknown as Worker).postMessage(reply, [reply.dose.buffer]);
};
