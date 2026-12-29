import { useState } from 'react';
import { useAnatomy } from '../body/useAnatomy.ts';
import { startingRequest, Treatment } from '../therapy/views/Treatment.tsx';
import { Find } from './Find.tsx';
import { Problem } from './Problem.tsx';
import { STEPS, patientById, type PatientCase, type StepId } from './patients.ts';

const NEXT: Record<StepId, string> = { problem: 'Scan the patient', scan: 'Plan the treatment', plan: 'Check the plan', check: 'Choose another patient' };

export default function Patient({ patient, step }: { patient: PatientCase; step: StepId }) {
  const [found, setFound] = useState(false);
  const [request, setRequest] = useState(() => startingRequest(patient.sex, patient.case));
  const { anatomy, failed } = useAnatomy(patient.sex);
  const at = STEPS.findIndex((s) => s.id === step);
  const link = (id: StepId) => `#/patient/${patient.id}/${id}`;
  const twin = patient.twin ? patientById(patient.twin) : null;
  const next = STEPS[at + 1];
  const foot = (
    <div className="foot">
      {at > 0 && <a className="button" href={link(STEPS[at - 1].id)}>Back</a>}
      <a className="button primary" href={next ? link(next.id) : '#/'}>{NEXT[step]}</a>
    </div>
  );
  return (
    <>
      <div className="case">
        <p><b>{patient.name}</b><span>{patient.sex === 'male' ? 'Man' : 'Woman'}</span>{twin && <a href={`#/patient/${twin.id}/${step}`}>See it in {twin.sex === 'male' ? 'a man' : 'a woman'}</a>}</p>
        <nav aria-label="Steps"><ol className="steps">
          {STEPS.map((s, i) => <li key={s.id} className={i < at ? 'done' : ''}><a href={link(s.id)} aria-current={s.id === step ? 'step' : undefined}><i>{i + 1}</i>{s.name}</a></li>)}
        </ol></nav>
      </div>
      {step === 'problem' && <Problem patient={patient} foot={foot} />}
      {step === 'scan' && <Find patient={patient} found={found} onFound={() => setFound(true)} foot={foot} />}
      {(step === 'plan' || step === 'check') && (failed ? <p className="loading">The body could not be loaded. Reload the page to try again.</p>
        : anatomy ? <Treatment anatomy={anatomy} request={request} onRequest={setRequest} mode={step} onPlan={() => { location.hash = link('plan'); }} foot={foot} />
          : <p className="loading">Loading the body…</p>)}
    </>
  );
}
