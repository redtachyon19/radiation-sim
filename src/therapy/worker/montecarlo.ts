import { combine, monteCarloDose, prepareBeam } from '../model/plan.ts';
import { loadPatient } from './patient.ts';
import type { BatchReply, BatchRequest } from './protocol.ts';

self.onmessage = async (e: MessageEvent<BatchRequest>) => {
  const r = e.data;
  const p = await loadPatient(r);
  const doses = r.beams.map((b, i) => (r.factors[i] > 0
    ? monteCarloDose(p.volume, prepareBeam(p, r.modality, b.angle, r.margin), r.histories, r.seed * 31 + i)
    : new Float32Array(p.volume.material.length)));
  const reply: BatchReply = { run: r.run, dose: combine(doses, r.factors, p.volume.material.length) };
  (self as unknown as Worker).postMessage(reply, [reply.dose.buffer]);
};
