import { patientById, STEPS, type PatientCase, type StepId } from '../patient/patients.ts';

export type Route =
  | { page: 'home' } | { page: 'experiments' } | { page: 'tank' } | { page: 'scanner'; preset: string } | { page: 'how'; part: 'scan' | 'dose' }
  | { page: 'patient'; patient: PatientCase; step: StepId };

export function parseRoute(hash: string): Route {
  const [page, id, step] = hash.replace(/^#\/?/, '').split('/');
  if (page === 'patient') {
    const patient = patientById(id);
    if (patient) return { page, patient, step: STEPS.find((s) => s.id === step)?.id ?? 'problem' };
  }
  if (page === 'experiments') return id === 'water' ? { page: 'tank' } : id === 'scanner' ? { page: 'scanner', preset: step ?? '' } : { page };
  if (page === 'how') return { page, part: id === 'dose' ? 'dose' : 'scan' };
  return { page: 'home' };
}
