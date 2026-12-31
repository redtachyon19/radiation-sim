import { loadAnatomy } from '../../body/load.ts';
import { titaniumSkeleton } from '../../body/model/anatomy.ts';
import { buildPatient, type Patient } from '../model/cases.ts';
import type { PatientChoice } from './protocol.ts';

let last: { key: string; patient: Patient } | null = null;

/** The body for a plan. The last one is kept, so the same object comes back until something about the patient changes. */
export async function loadPatient({ sex, case: id, pelvis, titanium }: PatientChoice): Promise<Patient> {
  const anatomy = await loadAnatomy(sex, pelvis);
  const key = [sex, id, pelvis, titanium].join();
  if (last?.key !== key) last = { key, patient: buildPatient(titanium ? titaniumSkeleton(anatomy) : anatomy, id) };
  return last.patient;
}
