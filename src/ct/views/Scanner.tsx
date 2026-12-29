import { useMemo, useState } from 'react';
import { HEIGHT, type Sex } from '../../body/model/anatomy.ts';
import { MATERIAL_NAMES } from '../../body/model/materials.ts';
import { useAnatomy } from '../../body/useAnatomy.ts';
import { BodyMap } from '../../shared/BodyMap.tsx';
import { Check, NumberField, PresetList, Readouts, Segmented } from '../../shared/controls.tsx';
import { LineChart } from '../../shared/LineChart.tsx';
import { SERIES } from '../../shared/theme.ts';
import { GEOMETRY, PRESETS, WINDOWS, hipHeight, presetSettings, type FilterName, type Method, type ScanSettings, type WindowName } from '../model/settings.ts';
import { scanProgress, scanStatus, useScan } from '../worker/useScan.ts';
import { ERROR_RANGE, ScanImage, Sinogram, type Display } from './ScanImage.tsx';

const FIELD = GEOMETRY.fieldOfView;

export function Scanner({ start }: { start: string }) {
  const first = PRESETS.find((p) => p.id === start) ?? PRESETS[0];
  const [sex, setSex] = useState<Sex>('male');
  const [preset, setPreset] = useState<string | null>(first.id);
  const [settings, setSettings] = useState<ScanSettings>(() => presetSettings(first, sex));
  const [windowName, setWindow] = useState<WindowName>(first.window);
  const [display, setDisplay] = useState<Display>('measured');
  const [row, setRow] = useState(0);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const { scan, again } = useScan(sex, settings);
  const { anatomy, failed } = useAnatomy(sex);
  const change = (s: Partial<ScanSettings>) => { setSettings((old) => ({ ...old, ...s })); setPreset(null); };
  const load = (id: string, body: Sex) => {
    const p = PRESETS.find((q) => q.id === id)!;
    setPreset(id); setSettings(presetSettings(p, body)); setWindow(p.window); setDisplay('measured');
  };
  const result = scan?.result ?? null;
  const shown: Display = result ? display : 'measured';
  const status = failed ? 'The body could not be loaded. Reload the page.' : scanStatus(scan, settings);

  const profile = useMemo(() => {
    if (!scan) return null;
    const { size } = scan;
    const j = Math.max(0, Math.min(size - 1, Math.floor(((row + FIELD / 2) / FIELD) * size)));
    const x = Float64Array.from({ length: size }, (_, i) => ((i + 0.5) / size - 0.5) * FIELD);
    return { x, measured: scan.hounsfield.slice(j * size, (j + 1) * size), truth: result?.truth.hounsfield.slice(j * size, (j + 1) * size) ?? null };
  }, [scan, row, result]);
  const series = useMemo(() => (profile ? [
    ...(profile.truth ? [{ label: 'true body', color: SERIES[1], values: profile.truth }] : []),
    { label: 'scan', color: SERIES[0], values: profile.measured },
  ] : []), [profile]);

  const at = scan && hover ? hover.map((v) => Math.floor(((v + FIELD / 2) / FIELD) * scan.size)) : null;
  const index = at && scan && at.every((v) => v >= 0 && v < scan.size) ? at[1] * scan.size + at[0] : null;

  return (
    <div className="work">
      <div className="viewport">
        <div className="toolbar">
          <Segmented<Display> label="Show" value={shown} options={[['measured', 'Scan'], ['truth', 'True body'], ['error', 'Error']]} onChange={setDisplay} />
          <Segmented<WindowName> label="Contrast window" value={windowName} options={(Object.keys(WINDOWS) as WindowName[]).map((k) => [k, WINDOWS[k].name] as const)} onChange={setWindow} />
        </div>
        <ScanImage scan={scan} views={settings.views} status={status} windowName={windowName} display={shown} onHover={setHover}
          onPick={(_, y) => setRow(Math.max(-22, Math.min(22, y)))}
          overlay={(ctx, scale) => {
            const half = Math.sqrt(Math.max(0, (FIELD / 2) ** 2 - row ** 2));
            ctx.strokeStyle = SERIES[0];
            ctx.lineWidth = 1 / scale;
            ctx.setLineDash([5 / scale, 4 / scale]);
            ctx.beginPath(); ctx.moveTo(-half, row); ctx.lineTo(half, row); ctx.stroke();
          }}>
          {index != null && scan && (
            <div className="probe">{scan.hounsfield[index].toFixed(0)} HU{result && <> · truly {result.truth.hounsfield[index].toFixed(0)} ({MATERIAL_NAMES[result.truth.material[index]]})</>}</div>
          )}
        </ScanImage>
        {shown === 'error' && <p className="note"><b className="key" style={{ borderColor: SERIES[0] }}>Too bright</b> and <b className="key" style={{ borderColor: SERIES[1] }}>too dark</b>, full color at {ERROR_RANGE} HU.</p>}
        <Sinogram scan={scan} views={settings.views} />
        <div className="progress">
          <button type="button" onClick={again}>{scan && scan.phase !== 'done' ? 'Restart' : 'Scan again'}</button>
          <progress max={1} value={scanProgress(scan, settings)} aria-label="Scan progress" />
          <span role="status">{status}</span>
        </div>
      </div>
      <aside className="column" aria-label="Scanner experiments">
        <section>
          <a className="back" href="#/experiments">All experiments</a>
          <h1>Break the scanner</h1>
          <p>Pick a problem and see what it does to the picture. Then change the settings and try to fix it.</p>
          <PresetList items={PRESETS} value={preset} onPick={(id) => load(id, sex)} />
        </section>
        <Readouts items={[
          ['Soft tissue error', result ? result.quality.softError.toFixed(0) : '–', 'HU'],
          ['Mean energy', result ? result.meanKev.toFixed(0) : '–', 'keV'],
          ['Darkest ray', result ? (result.fewestPhotons < 10 ? result.fewestPhotons.toFixed(1) : Math.round(result.fewestPhotons).toLocaleString('en')) : '–', 'photons'],
        ]} />
        <section>
          <h2>X-rays</h2>
          <NumberField label="Exposure, mAs" value={settings.mas} min={5} max={600} step={5} onChange={(mas) => change({ mas })} hint="How many X-rays. Four times as many halves the grain." />
          <NumberField label="Angles" value={settings.views} min={30} max={900} step={30} onChange={(views) => change({ views: Math.round(views) })} hint="Pictures taken in one full turn." />
          <NumberField label="Tube voltage, kV" value={settings.kvp} min={80} max={140} step={10} onChange={(kvp) => change({ kvp })} hint="Higher voltage gets through more, but separates tissues less." />
          <Check label="Random photon noise" checked={settings.noise} onChange={(noise) => change({ noise })} />
          <Check label="Beam hardening correction" checked={settings.waterCorrection} onChange={(waterCorrection) => change({ waterCorrection })} />
        </section>
        <section>
          <h2>How the picture is calculated</h2>
          <Segmented<Method> label="Method" value={settings.method} options={[['fbp', 'Direct'], ['iterative', 'Iterative']]} onChange={(method) => change({ method })} />
          {settings.method === 'fbp' ? (
            <div className="field">
              <div className="field-head"><label htmlFor="filter">Filter</label>
                <select id="filter" value={settings.filter} onChange={(e) => change({ filter: e.target.value as FilterName })}>
                  <option value="hann">Hann (smooth)</option><option value="shepp-logan">Shepp–Logan</option><option value="ramp">Ramp (sharp)</option><option value="none">None (blurred)</option>
                </select>
              </div>
              <p className="hint">Choose <i>None</i> to see why a filter is needed.</p>
            </div>
          ) : (
            <>
              <NumberField label="Rounds" value={settings.iterations} min={1} max={30} step={1} onChange={(iterations) => change({ iterations: Math.round(iterations) })} hint="Each round compares the image with the measurements and corrects it." />
              <NumberField label="Smoothing" value={settings.smoothing} min={0} max={1} step={0.05} onChange={(smoothing) => change({ smoothing })} hint="Prefers flat areas with sharp edges." />
            </>
          )}
        </section>
        <section>
          <div className="section-head"><h2>Where to scan</h2>
            <Segmented<Sex> label="Digital body" value={sex} options={[['male', 'Man'], ['female', 'Woman']]} onChange={(s) => { setSex(s); load(preset ?? first.id, s); }} /></div>
          <BodyMap sex={sex} anatomy={anatomy?.sex === sex ? anatomy : null} z={settings.z} onChange={(z) => change({ z })} />
          <NumberField label="Height, cm" value={settings.z} min={1} max={Math.floor(HEIGHT[sex])} step={0.5} onChange={(z) => change({ z })} />
          <Check label="Titanium hip" checked={settings.implant} onChange={(implant) => change({ implant, ...(implant ? { z: hipHeight(sex) } : {}) })} />
        </section>
        <section>
          <div className="section-head"><h2>Along the dashed line</h2>
            <div className="legend">{series.map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>)}</div></div>
          {profile && <LineChart label="CT number along the dashed line, scan and true body" x={profile.x} series={series} xLabel="cm across" yLabel="HU" yRange={[-1100, 1600]} unit=" HU" />}
          <p className="hint">Water is 0 and air is −1000. Click the image to move the line.</p>
        </section>
      </aside>
    </div>
  );
}
