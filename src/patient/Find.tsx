import { useMemo, useState, type ReactNode } from 'react';
import { OUTSIDE, cutLayer } from '../body/model/anatomy.ts';
import { ORGANS, ORGAN_IDS, organIndex } from '../body/model/organs.ts';
import { useAnatomy } from '../body/useAnatomy.ts';
import { DEFAULT_SCAN, GEOMETRY, WINDOWS, type ScanSettings, type WindowName } from '../ct/model/settings.ts';
import { ScanImage, Sinogram } from '../ct/views/ScanImage.tsx';
import { scanProgress, scanStatus, useScan } from '../ct/worker/useScan.ts';
import { NumberField, Readouts, Segmented } from '../shared/controls.tsx';
import { ACCENT } from '../shared/theme.ts';
import { caseById, tumorSite } from '../therapy/model/cases.ts';
import { contourPath } from '../therapy/rendering/overlay.ts';
import type { PatientCase } from './patients.ts';

const signed = (x: number) => x.toFixed(0).replace('-', '−');
const FORGIVE = 0.6;
const AROUND = 1;
const EDGE = 0.25;

export function Find({ patient, found, onFound, foot }: { patient: PatientCase; found: boolean; onFound: () => void; foot: ReactNode }) {
  const { sex } = patient;
  const treatment = caseById(sex, patient.case);
  const [windowName, setWindow] = useState<WindowName>(patient.window);
  const [settings, setSettings] = useState<ScanSettings>(() => ({ ...DEFAULT_SCAN, z: treatment.isocenter[2], mas: patient.exposure, tumor: tumorSite(patient.case) }));
  const [miss, setMiss] = useState<string | null>(null);
  const { scan } = useScan(sex, settings);
  const { anatomy, failed } = useAnatomy(sex);
  const done = scan?.phase === 'done';

  const target = useMemo(() => {
    if (!anatomy) return null;
    const layer = cutLayer({ anatomy, tumor: settings.tumor }, settings.z);
    const index = organIndex(treatment.target);
    return { layer, index, path: contourPath(layer.nx, layer.ny, (i) => (layer.organ[i] === index ? 1 : 0), 0.5) };
  }, [anatomy, settings.tumor, settings.z, treatment]);

  const organsNear = (x: number, y: number, reach: number): Set<number> => {
    const seen = new Set<number>();
    if (!target) return seen;
    const { layer: l } = target;
    const n = Math.ceil(reach / l.d);
    const [i, j] = [Math.floor((x - l.x0) / l.d), Math.floor((y - l.y0) / l.d)];
    for (let b = -n; b <= n; b++) for (let a = -n; a <= n; a++) {
      if (Math.hypot(a, b) > n || i + a < 0 || j + b < 0 || i + a >= l.nx || j + b >= l.ny) continue;
      seen.add(l.organ[(j + b) * l.nx + i + a]);
    }
    return seen;
  };

  const reading = useMemo(() => {
    if (!scan || !done || !target || !found) return null;
    let [inside, n, outside, m] = [0, 0, 0, 0];
    const d = GEOMETRY.fieldOfView / scan.size;
    const [cx, cy] = treatment.isocenter;
    const reach = 4;
    for (let j = 0; j < scan.size; j++) for (let i = 0; i < scan.size; i++) {
      const [x, y] = [(i + 0.5) * d - GEOMETRY.fieldOfView / 2, (j + 0.5) * d - GEOMETRY.fieldOfView / 2];
      if (Math.hypot(x - cx, y - cy) > reach) continue;
      const close = organsNear(x, y, EDGE);
      const value = scan.hounsfield[j * scan.size + i];
      if (close.size === 1 && close.has(target.index)) { inside += value; n++; } else if (!close.has(target.index) && organsNear(x, y, AROUND).has(target.index)) { outside += value; m++; }
    }
    return n && m ? { inside: inside / n, outside: outside / m } : null;
  }, [scan, done, target, found]);

  const guess = (x: number, y: number, dragging: boolean) => {
    if (dragging || !done || found || !target) return;
    if (organsNear(x, y, FORGIVE).has(target.index)) { setMiss(null); onFound(); return; }
    const [hit] = organsNear(x, y, 0);
    setMiss(hit === undefined || hit === OUTSIDE ? 'That is outside the body.' : `That is part of this: ${ORGANS[ORGAN_IDS[hit]].name.toLowerCase()}.`);
  };
  const status = failed ? 'The body could not be loaded. Reload the page.' : scanStatus(scan, settings);

  return (
    <div className="work">
      <div className="viewport">
        <div className="toolbar">
          <Segmented<WindowName> label="Contrast window" value={windowName} options={(Object.keys(WINDOWS) as WindowName[]).map((k) => [k, WINDOWS[k].name] as const)} onChange={setWindow} />
        </div>
        <ScanImage scan={scan} views={settings.views} status={status} windowName={windowName} onPick={guess}
          overlay={found && target ? (ctx, scale) => {
            const { layer: l, path } = target;
            ctx.translate(l.x0, l.y0);
            ctx.scale(l.d, l.d);
            ctx.strokeStyle = ACCENT;
            ctx.lineWidth = 2.5 / (scale * l.d);
            ctx.stroke(path);
          } : undefined} />
        <Sinogram scan={scan} views={settings.views} />
        <div className="progress"><progress max={1} value={scanProgress(scan, settings)} aria-label="Scan progress" /><span role="status">{status}</span></div>
      </div>
      <aside className="column" aria-label="Find the tumor">
        <section>
          <h1>{found ? 'Found it' : 'Click the tumor in the scan'}</h1>
          {found ? <p>{patient.found}</p> : (
            <>
              <p>The scanner circles the patient and sends X-rays through one slice. {patient.clue}</p>
              <p className="miss" role="alert">{miss && `${miss} Try again.`}</p>
              <button type="button" disabled={!done} onClick={() => { setMiss(null); onFound(); }}>Show me</button>
            </>
          )}
        </section>
        {reading && (
          <>
            <Readouts items={[['The target reads', signed(reading.inside), 'HU'], ['Around it', signed(reading.outside), 'HU']]} />
            <section><p className="hint">HU measures how strongly tissue stops X-rays. Air is −1000, water is 0 and hard bone is above 1000. The further apart these two numbers are, the easier the target is to see.</p></section>
          </>
        )}
        <section>
          <h2>Could you use less radiation?</h2>
          <p>A scan is radiation too. Turn it down and see when the target becomes hard to spot.</p>
          <NumberField label="Exposure, mAs" value={settings.mas} min={5} max={600} step={5} onChange={(mas) => setSettings((s) => ({ ...s, mas }))} />
          <NumberField label="Angles" value={settings.views} min={30} max={900} step={30} onChange={(views) => setSettings((s) => ({ ...s, views: Math.round(views) }))} />
        </section>
        {foot}
      </aside>
    </div>
  );
}
