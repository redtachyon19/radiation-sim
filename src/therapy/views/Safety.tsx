import type { Patient } from '../model/cases.ts';
import { coverage, type Coverage, type Verdict } from '../model/limits.ts';
import type { StructureDose } from '../model/plan.ts';
import { structureName } from '../rendering/PlaneView.tsx';

const VERDICTS: Record<Verdict, string> = { safe: 'Safe', close: 'Close to the limit', over: 'Over the limit' };
const COVERAGE: Record<Coverage, [Verdict, string]> = {
  full: ['safe', 'gets the dose it needs.'],
  edge: ['close', 'gets the dose it needs, except at its edge.'],
  low: ['over', 'gets too little dose, so the cancer may grow back.'],
  high: ['over', 'gets more than it needs. That does little extra good, and the healthy tissue in and around it may scar or die.'],
};

export function Safety({ patient, structures }: { patient: Patient; structures: StructureDose[] | undefined }) {
  const tank = patient.case.id === 'water';
  const [target, ...organs] = structures ?? [];
  const over = organs.filter((s) => s.check?.verdict === 'over').length;
  const [color, says] = target ? COVERAGE[coverage(target, patient.case.prescription)] : [];
  return (
    <section className="safety" aria-label="What this does to the patient">
      <h2>What this does to the patient</h2>
      {tank ? <p className="outcome">Nothing. This is a tank of water, so there is no one to harm.</p> : !target ? <p className="outcome">Calculating…</p> : (
        <>
          <p className="outcome" aria-live="polite">
            <b className={color}>The {structureName(target.id).toLowerCase()} {says}</b>{' '}
            {over ? <b className="over">{over === 1 ? '1 organ is' : `${over} organs are`} over the limit.</b> : 'No organ is over its limit.'}
          </p>
          <ul>
            {organs.map(({ id, check }) => (
              <li key={id}>
                <div className="field-head"><span>{structureName(id)}</span><b className={check?.verdict}>{check ? VERDICTS[check.verdict] : 'No set limit'}</b></div>
                {check && <div className={`used ${check.verdict}`}><i style={{ width: `${Math.min(100, 100 * check.used)}%` }} /></div>}
                <p className="hint">{check ? check.said : 'Hospitals have no widely agreed limit for this one.'}</p>
                {check && check.verdict !== 'safe' && <p className={`hint ${check.verdict}`}>{check.verdict === 'over' ? 'More likely now' : 'Risk if it goes over'}: {check.harm}.</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
