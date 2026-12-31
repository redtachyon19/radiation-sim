import { PELVIS_STATES, type PelvisSelection, type PelvisState } from '../../body/model/presets.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MATERIAL_NAMES } from '../../body/model/materials.ts';
import { EXTENT, type Sex } from '../../body/model/anatomy.ts';
import { useAnatomy } from '../../body/useAnatomy.ts';
import { BodyMap } from '../../shared/BodyMap.tsx';
import { Canvas, bitmap, fit } from '../../shared/Canvas.tsx';
import { Check, NumberField, PresetList, Readouts, Segmented } from '../../shared/controls.tsx';
import { LineChart } from '../../shared/LineChart.tsx';
import { ACCENT, INK_2, SANS, SERIES } from '../../shared/theme.ts';
import { GEOMETRY, WINDOWS, hipHeight, presetSettings, presetsFor, type FilterName, type Method, type ScanSettings, type WindowName } from '../model/settings.ts';
import type { ScanMessage, ScanRequest } from '../worker/worker.ts';

type Display = 'measured' | 'truth' | 'error';
const FIELD = GEOMETRY.fieldOfView;
const ERROR_RANGE = 200;

function useScan(sex: Sex, pelvis: PelvisState, settings: ScanSettings): { scan: ScanMessage | null; again: () => void } {
  const worker = useRef<Worker | null>(null);
  const id = useRef(0);
  const [scan, setScan] = useState<ScanMessage | null>(null);
  const [run, setRun] = useState(0);
  useEffect(() => {
    setScan(null);
    const w = new Worker(new URL('../worker/worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<ScanMessage>) => { if (e.data.id === id.current) setScan(e.data); };
    worker.current = w;
    return () => w.terminate();
  }, [pelvis]);
  useEffect(() => {
    const request = ++id.current;
    const timer = setTimeout(() => worker.current?.postMessage({ id: request, sex, pelvis, settings } satisfies ScanRequest), 200);
    return () => clearTimeout(timer);
  }, [sex, pelvis, settings, run]);
  return { scan, again: () => setRun((n) => n + 1) };
}

export function Scanner({ sex, pelvis, onPelvis }: { sex: Sex } & PelvisSelection) {
  const presets = presetsFor(sex);
  const [preset, setPreset] = useState<string | null>(presets[0].id);
  const [settings, setSettings] = useState<ScanSettings>(() => presetSettings(presets[0], sex));
  const [windowName, setWindow] = useState<WindowName>('soft');
  const [display, setDisplay] = useState<Display>('measured');
  const [row, setRow] = useState(0);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const { scan, again } = useScan(sex, pelvis, settings);
  const { anatomy, failed } = useAnatomy(sex, pelvis);
  const change = (s: Partial<ScanSettings>) => { setSettings((old) => ({ ...old, ...s })); setPreset(null); };
  const result = scan?.result ?? null;
  const shown: Display = result ? display : 'measured';

  const picture = useMemo(() => {
    if (!scan) return null;
    const { center, width } = WINDOWS[windowName];
    return bitmap(scan.size, scan.size, (data) => {
      for (let i = 0; i < scan.hounsfield.length; i++) {
        const v = scan.hounsfield[i];
        const t = result?.truth.hounsfield[i] ?? 0;
        if (shown === 'error') {
          const f = Math.max(-1, Math.min(1, (v - t) / ERROR_RANGE));
          const pole = f > 0 ? [231, 102, 36] : [51, 140, 237];
          for (let k = 0; k < 3; k++) data[i * 4 + k] = 28 + Math.abs(f) * (pole[k] - 28);
        } else data.fill(255 * Math.max(0, Math.min(1, ((shown === 'truth' ? t : v) - center) / width + 0.5)), i * 4, i * 4 + 3);
        data[i * 4 + 3] = 255;
      }
    });
  }, [scan, windowName, shown, result]);

  const sinogram = useMemo(() => {
    if (!scan) return null;
    const n = GEOMETRY.detectors;
    const views = scan.sinogram.length / n;
    let top = 0.1;
    for (const v of scan.sinogram) top = Math.max(top, v);
    return bitmap(Math.max(1, views), n, (data) => {
      for (let v = 0; v < views; v++) for (let d = 0; d < n; d++) {
        const p = (d * views + v) * 4;
        data.fill(255 * Math.max(0, scan.sinogram[v * n + d] / top), p, p + 3);
        data[p + 3] = 255;
      }
    });
  }, [scan]);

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

  const busy = scan && scan.phase !== 'done';
  const at = scan && hover ? hover.map((v) => Math.floor(((v + FIELD / 2) / FIELD) * scan.size)) : null;
  const index = at && scan && at.every((v) => v >= 0 && v < scan.size) ? at[1] * scan.size + at[0] : null;
  const place = (w: number, h: number) => fit(w, h, FIELD * 1.12, FIELD * 1.12, 2);
  const locate = (x: number, y: number, w: number, h: number): [number, number] => {
    const f = place(w, h);
    return [(x - w / 2) / f.scale, (y - h / 2) / f.scale];
  };
  const status = failed ? 'The body could not be loaded. Reload the page.' : !scan ? 'Starting…' : scan.phase === 'scanning' ? `Scanning: ${scan.view} of ${settings.views} angles`
    : scan.phase === 'solving' ? `Solving: round ${scan.iteration} of ${settings.iterations}` : 'Scan complete';

  return (
    <div className="lab">
      <aside className="panel left" aria-label="Scan settings">
        <section>
          <h2>Experiment</h2>
          {sex === 'male' && <Segmented<PelvisState> label="Penile state" value={pelvis} options={PELVIS_STATES} onChange={onPelvis} />}
          <PresetList items={presets} value={preset} onPick={(id) => {
            const p = presets.find((q) => q.id === id)!;
            setPreset(id); setSettings(presetSettings(p, sex)); setWindow(p.window); setDisplay('measured');
          }} />
        </section>
        <section>
          <h2>X-ray beam</h2>
          <NumberField label="Tube voltage, kV" value={settings.kvp} min={80} max={140} step={10} onChange={(kvp) => change({ kvp })} hint="Higher voltage gets through more, but separates tissues less." />
          <NumberField label="Exposure, mAs" value={settings.mas} min={5} max={600} step={5} onChange={(mas) => change({ mas })} hint="How many X-rays. Four times as many halves the grain." />
          <NumberField label="Angles" value={settings.views} min={30} max={900} step={30} onChange={(views) => change({ views: Math.round(views) })} hint="Pictures taken in one full turn." />
        </section>
        <section>
          <h2>Reconstruction</h2>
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
          <h2>Physics</h2>
          <Check label="Random photon noise" checked={settings.noise} onChange={(noise) => change({ noise })} />
          <Check label="Beam hardening correction" checked={settings.waterCorrection} onChange={(waterCorrection) => change({ waterCorrection })} />
          <Check label="Titanium hip" checked={settings.implant} onChange={(implant) => change({ implant, ...(implant ? { z: hipHeight(sex) } : {}) })} />
        </section>
      </aside>
      <div className="stage">
        <div className="toolbar">
          <Segmented<Display> label="Show" value={shown} options={[['measured', 'Scan'], ['truth', 'True body'], ['error', 'Error']]} onChange={setDisplay} />
          <Segmented<WindowName> label="Contrast window" value={windowName} options={(Object.keys(WINDOWS) as WindowName[]).map((k) => [k, WINDOWS[k].name] as const)} onChange={setWindow} />
        </div>
        <Canvas className="main" label={`CT image, ${status}`} cursor="crosshair"
          onDown={(x, y, w, h) => setRow(Math.max(-22, Math.min(22, locate(x, y, w, h)[1])))}
          onMove={(x, y, w, h, e) => { const p = locate(x, y, w, h); setHover(p); if (e.buttons) setRow(Math.max(-22, Math.min(22, p[1]))); }}
          onLeave={() => setHover(null)}
          paint={(ctx, w, h) => {
            const f = place(w, h);
            const r = (FIELD / 2) * f.scale;
            const [cx, cy] = [w / 2, h / 2];
            if (picture) {
              ctx.save();
              ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.clip();
              ctx.imageSmoothingQuality = 'high';
              ctx.drawImage(picture, cx - r, cy - r, 2 * r, 2 * r);
              ctx.restore();
            }
            ctx.strokeStyle = '#3A4C60';
            ctx.lineWidth = 1;
            const ring = r * 1.06;
            ctx.beginPath(); ctx.arc(cx, cy, ring, 0, 7); ctx.stroke();
            if (scan?.phase === 'scanning') {
              const t = (2 * Math.PI * scan.view) / settings.views;
              const [sx, sy] = [cx + ring * Math.sin(t), cy - ring * Math.cos(t)];
              ctx.strokeStyle = ACCENT;
              ctx.lineWidth = 3;
              ctx.beginPath(); ctx.arc(cx, cy, ring, -Math.PI / 2, -Math.PI / 2 + t); ctx.stroke();
              ctx.fillStyle = 'rgba(83,221,189,.10)';
              ctx.beginPath(); ctx.moveTo(sx, sy); ctx.arc(cx, cy, ring, t + Math.PI / 2 - 0.85, t + Math.PI / 2 + 0.85); ctx.closePath(); ctx.fill();
              ctx.fillStyle = ACCENT;
              ctx.beginPath(); ctx.arc(sx, sy, 6, 0, 7); ctx.fill();
            } else if (scan) {
              ctx.strokeStyle = SERIES[0];
              ctx.globalAlpha = 0.75;
              ctx.setLineDash([5, 4]);
              const half = Math.sqrt(Math.max(0, r * r - (row * f.scale) ** 2));
              ctx.beginPath(); ctx.moveTo(cx - half, cy + row * f.scale); ctx.lineTo(cx + half, cy + row * f.scale); ctx.stroke();
              ctx.setLineDash([]);
              ctx.globalAlpha = 1;
            }
            ctx.fillStyle = INK_2;
            ctx.font = `12px ${SANS}`;
            ctx.textAlign = 'left';
            ctx.fillText('Right side of body', 14, h - 10);
            ctx.textAlign = 'right';
            ctx.fillText('Left side of body', w - 14, h - 10);
          }}>
          {index != null && scan && (
            <div className="probe">{scan.hounsfield[index].toFixed(0)} HU{result && <> · truly {result.truth.hounsfield[index].toFixed(0)} ({MATERIAL_NAMES[result.truth.material[index]]})</>}</div>
          )}
        </Canvas>
        {shown === 'error' && <p className="under hint"><b className="key" style={{ borderColor: SERIES[0] }}>Too bright</b> and <b className="key" style={{ borderColor: SERIES[1] }}>too dark</b>, full color at {ERROR_RANGE} HU.</p>}
        <div className="strip">
          <Canvas label="Raw measurements, one column per angle" paint={(ctx, w, h) => {
            if (!sinogram || !scan) return;
            const done = scan.phase === 'scanning' ? scan.view / settings.views : 1;
            ctx.drawImage(sinogram, 0, 0, w * done, h);
          }} />
          <p className="hint"><b>What the scanner measures.</b> Each column is one angle and brighter means more X-rays were stopped. The image above is computed from this and nothing else.</p>
        </div>
        <div className="transport">
          <button type="button" className="primary" onClick={again}>{busy ? 'Restart' : 'Scan again'}</button>
          <progress max={1} value={scan ? (scan.phase === 'scanning' ? scan.view / settings.views : scan.phase === 'solving' ? scan.iteration / settings.iterations : 1) : 0} aria-label="Scan progress" />
          <span className="status" role="status">{status}</span>
        </div>
      </div>
      <aside className="panel right" aria-label="Results">
        <Readouts items={[
          ['Soft tissue error', result ? result.quality.softError.toFixed(0) : '–', 'HU'],
          ['Mean energy', result ? result.meanKev.toFixed(0) : '–', 'keV'],
          ['Darkest ray', result ? (result.fewestPhotons < 10 ? result.fewestPhotons.toFixed(1) : Math.round(result.fewestPhotons).toLocaleString('en')) : '–', 'photons'],
        ]} />
        <section className="plot">
          <h2>Where to scan</h2>
          <BodyMap sex={sex} anatomy={anatomy} z={settings.z} onChange={(z) => change({ z })} />
          <NumberField label="Height, cm" value={settings.z} min={EXTENT[sex][0] + 1} max={Math.floor(EXTENT[sex][1])} step={0.5} onChange={(z) => change({ z })} />
        </section>
        <section className="plot grow">
          <header><h2>Along the dashed line</h2>
            <div className="legend">{series.map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>)}</div></header>
          {profile && <LineChart label="CT number along the dashed line, scan and true body" x={profile.x} series={series} xLabel="cm across" yLabel="HU" yRange={[-1100, 1600]} unit=" HU" />}
          <p className="caption">Water is 0 and air is −1000. Click the image to move the line.</p>
        </section>
      </aside>
    </div>
  );
}
