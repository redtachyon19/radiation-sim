import type { Sex } from '../../body/model/anatomy.ts';
import { Check, Info, NumberField, PresetList, Presets, Segmented } from '../../shared/controls.tsx';
import type { Beam, Modality } from '../model/beam.ts';
import { CASES, type CaseId } from '../model/cases.ts';
import { presetsFor, type PlanChoice } from '../model/presets.ts';

const MAX_BEAMS = 6;

export function Controls({ sex, id, onCase, preset, onPreset, titanium, onTitanium, modality, onModality, plan, standard, onChange }: {
  sex: Sex; id: CaseId; onCase: (id: CaseId) => void; preset: string | null; onPreset: (id: string) => void;
  titanium: boolean; onTitanium: (on: boolean) => void; modality: Modality; onModality: (m: Modality) => void;
  plan: PlanChoice; standard: PlanChoice; onChange: (change: Partial<PlanChoice>) => void;
}) {
  const beams = plan.beams[modality];
  const usual = standard.beams[modality];
  const setBeams = (next: Beam[]) => onChange({ beams: { ...plan.beams, [modality]: next } });
  const edit = (i: number, change: Partial<Beam>) => setBeams(beams.map((b, k) => (k === i ? { ...b, ...change } : b)));
  return (
    <>
      <section className="choices treat">
        <h2>What to treat</h2>
        <PresetList items={CASES[sex]} value={id} onPick={onCase} />
      </section>
      <div className="settings">
        <div>
        <section>
          <h2>Patient</h2>
          {id === 'water' ? <p className="hint">A tank of water has no bones.</p>
            : <Check label="Titanium skeleton" checked={titanium} onChange={onTitanium} info="Turns every bone into metal, which stops far more of the beam and scatters it." />}
        </section>
        <section>
          <h2>Radiation</h2>
          <div className="field">
            <div className="field-head"><span>Type<Info about="Radiation type">Photons are X-rays from a 6 MV machine, and pass right through the body. Protons are heavy particles that stop at a chosen depth and give most of their dose there.</Info></span></div>
            <Segmented<Modality> label="Radiation type" value={modality} options={[['photon', 'Photons'], ['proton', 'Protons']]} onChange={onModality} />
          </div>
          <NumberField label="Total dose, Gy" value={plan.total} usual={standard.total} {...(id === 'water' ? { min: 0.5, max: 4, step: 0.1 } : { min: 10, max: 120, step: 1 })} onChange={(total) => onChange({ total })}
            info="What the target gets on average, over the whole treatment. It is given as about 2 Gy a day for weeks, so that healthy tissue can recover. The same total in one go would do far more harm." />
          <NumberField label="Margin, cm" value={plan.margins[modality]} usual={standard.margins[modality]} min={0} max={2} step={0.1} onChange={(v) => onChange({ margins: { ...plan.margins, [modality]: v } })} info="How far the beam reaches past the edge of the target, in case the patient moves." />
        </section>
        </div>
        <section className="wide">
          <div className="beams-head"><h2>Beams<Info about="Beams">0° enters from the front, 90° from the patient's left. You can also drag the numbered handles. The share is how much of the dose a beam delivers, next to the others.</Info></h2>
          <button type="button" disabled={beams.length >= MAX_BEAMS} onClick={() => setBeams([...beams, { angle: (beams.length * 70 + 20) % 360, weight: 1 }])}>Add beam</button></div>
          {beams.length !== usual.length && <p className="hint changed">Normally {usual.length}</p>}
          <ol className="fields beams">
            {beams.map((b, i) => (
              <li key={i}>
                <div className="section-head"><b>Beam {i + 1}</b><button type="button" className="quiet" aria-label={`Remove beam ${i + 1}`} disabled={beams.length < 2} onClick={() => setBeams(beams.filter((_, k) => k !== i))}>Remove</button></div>
                <NumberField label={`Angle ${i + 1}, degrees`} value={b.angle} usual={usual[i]?.angle} min={0} max={355} step={5} onChange={(angle) => edit(i, { angle })} />
                <NumberField label={`Share ${i + 1}`} value={b.weight} usual={usual[i]?.weight} min={0} max={3} step={0.1} onChange={(weight) => edit(i, { weight })} />
              </li>
            ))}
          </ol>
        </section>
      </div>
      <Presets items={presetsFor(id)} value={preset} onPick={onPreset} />
    </>
  );
}
