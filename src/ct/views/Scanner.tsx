import type { PelvisState } from '../../body/model/presets.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MATERIAL_NAMES, materialIndex, type MaterialName } from '../../body/model/materials.ts';
import { cutLayer, type Anatomy, type Sex } from '../../body/model/anatomy.ts';
import { Canvas, bitmap, circle } from '../../shared/Canvas.tsx';
import { Segmented } from '../../shared/controls.tsx';
import { Scale, type Mark } from '../../shared/Scale.tsx';
import { ACCENT, INK_2, LINE_2, MINT, SANS, SECOND, YELLOW, faded } from '../../shared/theme.ts';
import { GEOMETRY, PRESETS, WIDE, WINDOWS, brightness, presetSettings, type Contrast, type ScanSettings, type WindowName } from '../model/settings.ts';
import type { ScanResult } from '../model/scan.ts';
import type { NormalMessage, ScanMessage, ScanRequest } from '../worker/worker.ts';
import type { CardLook } from '../../body/BodyCard.tsx';
import { Controls } from './Controls.tsx';
import { Results } from './Results.tsx';

type Display = 'measured' | 'truth' | 'error';
const ERROR_RANGE = 200;
const errorColor = (hu: number) => {
  const f = Math.max(-1, Math.min(1, hu / ERROR_RANGE));
  return (f > 0 ? YELLOW : MINT).map((pole) => 28 + Math.abs(f) * (pole - 28));
};
/** The CT numbers on the scale beside the image, and the tissues named there if the slice has them. Metal is far above it. */
const SCALE = [-1000, 2000] as const;
const NAMED: Partial<Record<MaterialName, string>> = { lung: 'Lung', fat: 'Fat', muscle: 'Muscle', brain: 'Brain', spongiosa: 'Spongy bone', bone: 'Hard bone', titanium: 'Titanium' };
/** How many cells of a tissue a slice needs before its contrast is offered: about 2 square cm. */
const ENOUGH = 200;
/** The scanner ring, next to the size of the image, and the room its moving dot needs, in pixels. The ring is as tall as the body card. */
const DOT = 7;

function useScan(sex: Sex, pelvis: PelvisState, titanium: boolean, arms: boolean, settings: ScanSettings): { scan: ScanMessage | null; normal: NormalMessage | null; again: () => void } {
  const worker = useRef<Worker | null>(null);
  const id = useRef(0);
  const [scan, setScan] = useState<ScanMessage | null>(null);
  const [normal, setNormal] = useState<NormalMessage | null>(null);
  const [run, setRun] = useState(0);
  useEffect(() => {
    setScan(null);
    setNormal(null);
    const w = new Worker(new URL('../worker/worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<ScanMessage | NormalMessage>) => {
      if (data.id !== id.current) return;
      if ('normal' in data) setNormal(data); else setScan(data);
    };
    worker.current = w;
    return () => w.terminate();
  }, [pelvis]);
  useEffect(() => {
    const request = ++id.current;
    const timer = setTimeout(() => worker.current?.postMessage({ id: request, sex, pelvis, titanium, arms, settings } satisfies ScanRequest), 200);
    return () => clearTimeout(timer);
  }, [sex, pelvis, titanium, arms, settings, run]);
  return { scan, normal, again: () => setRun((n) => n + 1) };
}

/** The scanner, for the slice at height `z`. The body it scans is beside it. */
export function Scanner({ sex, pelvis, anatomy, failed, z, look, onLook }: {
  sex: Sex; pelvis: PelvisState; anatomy: Anatomy | null; failed: boolean; z: number; look: CardLook; onLook: (look: CardLook) => void;
}) {
  const [preset, setPreset] = useState<string | null>(PRESETS[0].id);
  const [chosenSettings, setSettings] = useState<ScanSettings>(() => presetSettings(PRESETS[0], sex));
  const settings = useMemo(() => ({ ...chosenSettings, z }), [chosenSettings, z]);
  const [chosen, setWindow] = useState<WindowName>('soft');
  const [display, setDisplay] = useState<Display>('measured');
  const [row, setRow] = useState(0);
  const [hover, setHover] = useState<[number, number] | null>(null);
  // The male body ends at the hips, so he has no arms.
  const arms = look.arms && sex === 'female';
  const { scan, normal, again } = useScan(sex, pelvis, look.titanium, arms, settings);
  // Until the new scan starts, the old image keeps its own size.
  const field = (scan?.geometry ?? (arms ? WIDE : GEOMETRY)).fieldOfView;
  const reach = 0.44 * field;
  const change = (s: Partial<ScanSettings>) => { setSettings((old) => ({ ...old, ...s })); setPreset(null); };
  const result = scan?.result ?? null;
  const shown: Display = result ? display : 'measured';
  // While a new scan runs, the names of the last one stay.
  const [tissues, setTissues] = useState<ScanResult['tissues']>([]);
  useEffect(() => { if (result) setTissues(result.tissues); }, [result]);
  const marks: Mark[] = [{ name: 'Air', value: -1000 }, { name: 'Water', value: 0 },
    ...tissues.flatMap((t) => (NAMED[t.name] && t.pixels >= ENOUGH / 2 ? [{ name: NAMED[t.name]!, value: t.truth, ...(t.truth > SCALE[1] && { text: 'far above' }) }] : []))];

  // A contrast is offered only if the slice has the tissue it is for.
  const contrasts = useMemo(() => {
    const names = Object.keys(WINDOWS) as WindowName[];
    if (!anatomy) return names.filter((n) => !(WINDOWS[n] as Contrast).only);
    const { material } = cutLayer({ anatomy, arms }, settings.z);
    return names.filter((n) => {
      const { only } = WINDOWS[n] as Contrast;
      return !only || material.reduce((sum, m) => sum + Number(m === materialIndex(only)), 0) >= ENOUGH;
    });
  }, [anatomy, arms, settings.z]);
  const windowName = contrasts.includes(chosen) ? chosen : 'soft';
  const contrast: Contrast = WINDOWS[windowName];

  const picture = useMemo(() => {
    if (!scan) return null;
    return bitmap(scan.size, scan.size, (data) => {
      for (let i = 0; i < scan.hounsfield.length; i++) {
        const v = scan.hounsfield[i];
        const t = result?.truth.hounsfield[i] ?? 0;
        if (shown === 'error') {
          const c = errorColor(v - t);
          for (let k = 0; k < 3; k++) data[i * 4 + k] = c[k];
        } else data.fill(255 * brightness(shown === 'truth' ? t : v, contrast), i * 4, i * 4 + 3);
        data[i * 4 + 3] = 255;
      }
    });
  }, [scan, contrast, shown, result]);

  const busy = scan && scan.phase !== 'done';
  const at = scan && hover ? hover.map((v) => Math.floor(((v + field / 2) / field) * scan.size)) : null;
  const index = at && scan && at.every((v) => v >= 0 && v < scan.size) ? at[1] * scan.size + at[0] : null;
  const place = (w: number, h: number) => circle(w, h, field, DOT);
  const locate = (x: number, y: number, w: number, h: number): [number, number] => {
    const f = place(w, h);
    return [(x - w / 2) / f.scale, (y - h / 2) / f.scale];
  };
  const status = failed ? 'The body could not be loaded. Reload the page.' : !scan ? 'Starting…' : scan.phase === 'scanning' ? `Scanning: ${scan.view} of ${settings.views} angles`
    : scan.phase === 'solving' ? `Solving: round ${scan.iteration} of ${settings.iterations}` : 'Scan complete';

  return (
    <div className="stage">
      <div className="toolbar">
        <Segmented<Display> named label="Show" value={shown} options={[['measured', 'Scan'], ['truth', 'True body'], ['error', 'Error']]} onChange={setDisplay} />
        {shown === 'error' ? (
          <p className="hint"><b className="key" style={{ borderColor: SECOND }}>Too bright</b> and <b className="key" style={{ borderColor: ACCENT }}>too dark</b>, full color at {ERROR_RANGE} HU.</p>
        ) : (
          <>
            <Segmented<WindowName> named label="Contrast" value={windowName} options={contrasts.map((k) => [k, WINDOWS[k].name] as const)} onChange={setWindow} />
            <p className="hint">{contrast.note}</p>
          </>
        )}
      </div>
      <Canvas className="main" label={`CT image, ${status}`} cursor="crosshair"
        onDown={(x, y, w, h) => setRow(Math.max(-reach, Math.min(reach, locate(x, y, w, h)[1])))}
        onMove={(x, y, w, h, e) => { const p = locate(x, y, w, h); setHover(p); if (e.buttons) setRow(Math.max(-reach, Math.min(reach, p[1]))); }}
        onLeave={() => setHover(null)}
        paint={(ctx, w, h) => {
          const f = place(w, h);
          const { slice: r, ring } = f;
          const [cx, cy] = [w / 2, h / 2];
          if (picture) {
            ctx.save();
            ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.clip();
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(picture, cx - r, cy - r, 2 * r, 2 * r);
            ctx.restore();
          }
          ctx.strokeStyle = LINE_2;
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(cx, cy, ring, 0, 7); ctx.stroke();
          if (scan?.phase === 'scanning') {
            const t = (2 * Math.PI * scan.view) / settings.views;
            const [sx, sy] = [cx + ring * Math.sin(t), cy - ring * Math.cos(t)];
            ctx.strokeStyle = ACCENT;
            ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(cx, cy, ring, -Math.PI / 2, -Math.PI / 2 + t); ctx.stroke();
            ctx.fillStyle = faded(0.1);
            ctx.beginPath(); ctx.moveTo(sx, sy); ctx.arc(cx, cy, ring, t + Math.PI / 2 - 0.85, t + Math.PI / 2 + 0.85); ctx.closePath(); ctx.fill();
            ctx.fillStyle = ACCENT;
            ctx.beginPath(); ctx.arc(sx, sy, 6, 0, 7); ctx.fill();
          } else if (scan?.phase === 'solving') {
            // The scanner has stopped turning, so the ring fills up with the rounds instead.
            ctx.strokeStyle = ACCENT;
            ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(cx, cy, ring, -Math.PI / 2, -Math.PI / 2 + (2 * Math.PI * scan.iteration) / settings.iterations); ctx.stroke();
          } else if (scan) {
            ctx.strokeStyle = ACCENT;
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
          ctx.fillText('Right side', DOT, h - 10);
          ctx.textAlign = 'right';
          ctx.fillText('Left side', w - DOT, h - 10);
        }}>
        {index != null && scan && (
          <div className="probe">{scan.hounsfield[index].toFixed(0)} HU{result && <> · truly {result.truth.hounsfield[index].toFixed(0)} ({MATERIAL_NAMES[result.truth.material[index]]})</>}</div>
        )}
      </Canvas>
      {shown === 'error' ? (
        <Scale title="Error, HU" from={-ERROR_RANGE} to={ERROR_RANGE} color={(v) => `rgb(${errorColor(v).join()})`} at={index === null || !scan || !result ? null : scan.hounsfield[index] - result.truth.hounsfield[index]}
          marks={[{ name: 'Too bright', value: ERROR_RANGE }, { name: 'Correct', value: 0 }, { name: 'Too dark', value: -ERROR_RANGE }]} />
      ) : (
        <Scale title="What the grays mean" note={`The box is ${contrast.name} contrast. Everything above it is white, and below it black.`} from={SCALE[0]} to={SCALE[1]} marks={marks}
          color={(v) => { const b = 255 * brightness(v, contrast); return `rgb(${b},${b},${b})`; }} box={[contrast.center - contrast.width / 2, contrast.center + contrast.width / 2]} at={index === null || !scan ? null : (shown === 'truth' && result ? result.truth : scan).hounsfield[index]} />
      )}
      <Results scan={scan} normal={normal?.z === settings.z ? normal.normal : null} settings={settings} contrast={contrast} row={row} />
      <div className="controls">
        <div className="transport">
          <button type="button" className="primary" onClick={again}>{busy ? 'Restart' : 'Scan again'}</button>
          <span className="status" role="status">{status}</span>
        </div>
        <Controls sex={sex} look={look} onLook={onLook} settings={settings} onChange={change} preset={preset} onPreset={(id) => {
          setPreset(id); setSettings(presetSettings(PRESETS.find((p) => p.id === id)!, sex)); setDisplay('measured');
        }} />
      </div>
    </div>
  );
}
