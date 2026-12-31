import type { Sex } from '../../body/model/anatomy.ts';
import { Check, Info, NumberField, Presets, Segmented } from '../../shared/controls.tsx';
import { DEFAULT_SCAN, PRESETS, type FilterName, type Method, type ScanSettings } from '../model/settings.ts';
import type { CardLook } from '../../body/BodyCard.tsx';

const FILTERS: Record<FilterName, string> = { hann: 'Hann (smooth), default', 'shepp-logan': 'Shepp–Logan', ramp: 'Ramp (sharp)', none: 'None (blurred)' };

/** Every setting, in the order of a real scan, then the presets that fill them in. Anything that differs from a normal scan says so. */
export function Controls({ sex, look, onLook, settings, onChange, preset, onPreset }: {
  sex: Sex; look: CardLook; onLook: (look: CardLook) => void;
  settings: ScanSettings; onChange: (s: Partial<ScanSettings>) => void; preset: string | null; onPreset: (id: string) => void;
}) {
  const usual = DEFAULT_SCAN;
  return (
    <>
      <div className="settings">
        <div>
        <section>
          <h2>Patient</h2>
          <Check label="Titanium skeleton" checked={look.titanium} onChange={(titanium) => onLook({ ...look, titanium })} info="Turns every bone into metal, which stops far more X-rays." />
          {sex === 'female' && <Check label="Arms in the scan" checked={look.arms} onChange={(arms) => onLook({ ...look, arms })} info="On: down at her sides, in a wider scan. Off: raised out of the way, as in a hospital." />}
        </section>
        <section>
          <h2>Physics</h2>
          <Check label="Random photon noise" checked={settings.noise} usual={usual.noise} onChange={(noise) => onChange({ noise })} info="X-rays arrive at random, which gives the image its grain. Off, every count is perfect." />
          <Check label="Beam hardening correction" checked={settings.waterCorrection} usual={usual.waterCorrection} onChange={(waterCorrection) => onChange({ waterCorrection })} info="Makes up for weak X-rays being absorbed first." />
        </section>
        </div>
        <section>
          <h2>X-ray beam</h2>
          <NumberField label="Tube voltage, kV" value={settings.kvp} usual={usual.kvp} min={80} max={140} step={10} onChange={(kvp) => onChange({ kvp })} info="Higher voltage gets through more, but separates tissues less." />
          <NumberField label="Exposure, mAs" value={settings.mas} usual={usual.mas} min={5} max={600} step={5} onChange={(mas) => onChange({ mas })} info="How many X-rays. Four times as many halves the grain." />
          <NumberField label="Angles" value={settings.views} usual={usual.views} min={30} max={900} step={30} onChange={(views) => onChange({ views: Math.round(views) })} info="Pictures taken in one full turn." />
        </section>
        <section>
          <h2>Reconstruction</h2>
          <div className="field">
            <div className="field-head"><span>Method<Info about="Method">Direct uses a formula. Iterative guesses the image, compares it with the measurements and corrects it, which needs fewer angles.</Info></span></div>
            <Segmented<Method> label="Method" value={settings.method} options={[['fbp', 'Direct'], ['iterative', 'Iterative']]} onChange={(method) => onChange({ method })} />
            {settings.method !== usual.method && <p className="hint changed">Normally Direct</p>}
          </div>
          {settings.method === 'fbp' ? (
            <div className="field">
              <div className="field-head"><span><label htmlFor="filter">Filter</label><Info about="Filter">Sharpens each measurement before it is smeared back. Choose <i>None</i> to see why it is needed.</Info></span></div>
              <select id="filter" value={settings.filter} onChange={(e) => onChange({ filter: e.target.value as FilterName })}>
                {(Object.keys(FILTERS) as FilterName[]).map((f) => <option key={f} value={f}>{FILTERS[f]}</option>)}
              </select>
            </div>
          ) : (
            <>
              <NumberField label="Rounds" value={settings.iterations} usual={usual.iterations} min={1} max={30} step={1} onChange={(iterations) => onChange({ iterations: Math.round(iterations) })} info="Each round compares the image with the measurements and corrects it." />
              <NumberField label="Smoothing" value={settings.smoothing} usual={usual.smoothing} min={0} max={1} step={0.05} onChange={(smoothing) => onChange({ smoothing })} info="Prefers flat areas with sharp edges." />
            </>
          )}
        </section>
      </div>
      <Presets items={PRESETS} value={preset} onPick={onPreset} />
    </>
  );
}
