import { Suspense, lazy, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { EXTENT, HALF_WIDTH, SEXES, titaniumSkeleton, type Anatomy, type Sex } from './model/anatomy.ts';
import { PELVIS_STATES, type PelvisState } from './model/presets.ts';
import { ORGANS, SYSTEMS, belongsTo, type OrganId } from './model/organs.ts';
import type { usePreset } from './usePreset.ts';
import { Canvas, fit } from '../shared/Canvas.tsx';
import { Segmented } from '../shared/controls.tsx';
import { anatomyImage, cutPlane } from '../shared/planes.ts';
import { scoutImage } from '../shared/scout.ts';
import { WINDOWS } from '../ct/model/settings.ts';

const BodyScene = lazy(() => import('./rendering/BodyScene.tsx').then((m) => ({ default: m.BodyScene })));

type View = 'body' | 'scout' | 'coronal';
export interface CardLook { view: View; titanium: boolean; arms: boolean }
const VIEWS: readonly (readonly [View, string])[] = [['body', 'Body'], ['scout', 'Scout'], ['coronal', 'Coronal']];
/** What the card shows, in cm: how far to each side, and the room below and above the body.
    Her arms make her wide, and her hair is tied up above her head. His buttons need the room below him. */
const VIEW: Record<Sex, { half: number; below: number; above: number }> = { female: { half: HALF_WIDTH, below: 3, above: 12 }, male: { half: 19.5, below: 7, above: 7 } };
const D = 0.2;
/** How far behind the middle the coronal slice lies, in cm. */
const DEPTH = 0;
/** These hide what lies behind them, so the card starts without them. */
const HIDDEN: ReadonlySet<OrganId> = new Set(['muscle', 'fat', 'linings']);

const systemsOf = (sex: Sex) => SYSTEMS.map(([title, parts]) => [title, parts.filter((id) => belongsTo(id, sex))] as const).filter(([, ids]) => ids.length > 0);

/** The part of the body a treatment covers. The line stays inside it. */
export interface Zone { low: number; high: number; /** The middle of the target: across and up. */ target: readonly [number, number] }

/** The body beside both simulators: three ways to see it, with one line that sets the height of the slice.
    `away` says why the body is not in use, and hides the line. */
export function BodyCard({ line, zone = null, away = null, sex, onSex, look, onLook, preset, anatomy, failed, z, onChange }: {
  sex: Sex; onSex: (sex: Sex) => void; look: CardLook; onLook: (look: CardLook) => void; anatomy: Anatomy | null; failed: boolean; z: number; onChange: (z: number) => void;
  line: string; zone?: Zone | null; away?: string | null; preset: ReturnType<typeof usePreset>;
}) {
  const [bottom, top] = EXTENT[sex];
  const { half, below, above } = VIEW[sex];
  const [low, high] = [bottom - below, top + above];
  const { view, titanium } = look;
  const arms = look.arms && sex === 'female';
  const systems = useMemo(() => systemsOf(sex), [sex]);
  const [visible, setVisible] = useState<ReadonlySet<OrganId>>(() => new Set(systems.flatMap(([, ids]) => ids).filter((id) => !HIDDEN.has(id))));
  const card = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<readonly [number, number]>([0, 0]);
  useEffect(() => {
    const el = card.current!;
    const observer = new ResizeObserver(() => setSize([el.clientWidth, el.clientHeight]));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const place = (w: number, h: number) => fit(w, h, 2 * half, high - low);
  const scanned = useMemo(() => anatomy && (titanium ? titaniumSkeleton(anatomy) : anatomy), [anatomy, titanium]);
  const image = useMemo(() => {
    if (!scanned || view === 'body') return null;
    if (view === 'scout') return scoutImage(scanned, arms);
    const nz = Math.round((top - bottom) / D);
    // Metal is so much brighter than tissue that it needs the wide window, as in a hospital.
    const { center, width } = WINDOWS[titanium ? 'bone' : 'soft'];
    return anatomyImage(cutPlane({ anatomy: scanned, arms }, { nx: (2 * HALF_WIDTH) / D, ny: 1, nz, d: D, x0: -HALF_WIDTH, y0: DEPTH, z0: bottom }, 'coronal', DEPTH, D), center, width);
  }, [scanned, view, arms]);

  const [least, most] = zone ? [zone.low, zone.high] : [bottom + 1, top - 0.6];
  const limit = (v: number) => +Math.max(least, Math.min(most, v)).toFixed(1);
  const pick = (y: number, w: number, h: number) => { if (away) return; const f = place(w, h); onChange(limit(high - (y - f.y) / f.scale)); };
  const drag = (e: PointerEvent) => { const b = card.current!.getBoundingClientRect(); pick(e.clientY - b.top, b.width, b.height); };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowUp: 0.5, ArrowRight: 0.5, ArrowDown: -0.5, ArrowLeft: -0.5, PageUp: 5, PageDown: -5, Home: -1e3, End: 1e3 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    onChange(limit(z + step));
  };
  // With something inside to look at, the skin opens to one half.
  const open = [...visible].some((id) => id !== 'skin' && id !== 'hair');
  const f = place(...size);
  const toggle = (ids: readonly OrganId[], on: boolean) => setVisible((s) => { const n = new Set(s); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; });

  return (
    <aside className="panel left body-side" aria-label="Body">
      <div className="body-head">
        <Segmented<View> label="Body view" value={view} options={VIEWS} onChange={(v) => onLook({ ...look, view: v })} />
      </div>
      <div className="body-card" ref={card}>
        {view === 'body' ? (
          <Suspense fallback={<p className="notice">Loading the body…</p>}>
            <BodyScene sex={sex} visible={visible} boneFinish={titanium ? 'titanium' : 'bone'} skin={open ? 'half' : 'solid'} preset={sex === 'male' ? preset.at : null}
              focus={[0, 0, (low + high) / 2, 300]} flat={{ width: 2 * half, low, high, onClick: (y) => pick(y, ...size) }} />
          </Suspense>
        ) : (
          <Canvas cursor="ns-resize" label={view === 'scout' ? `Scout: an X-ray through the whole body, from front to back.${sex === 'female' && !arms ? ' The arms are faint because they are raised out of the way for the scan.' : ''}` : 'Coronal slice: the body cut from left to right, seen from the front.'}
            onDown={(_x, y, w, h, e) => { (e.target as Element).setPointerCapture(e.pointerId); pick(y, w, h); }}
            onMove={(_x, y, w, h, e) => { if (e.buttons) pick(y, w, h); }}
            paint={(ctx, w, h) => {
              if (!image) return;
              const at = place(w, h);
              ctx.imageSmoothingQuality = 'high';
              ctx.drawImage(image, w / 2 - HALF_WIDTH * at.scale, at.y + above * at.scale, 2 * HALF_WIDTH * at.scale, (top - bottom) * at.scale);
            }}>
            {!anatomy && <p className="notice">{failed ? 'The body could not be loaded. Reload the page to try again.' : 'Loading the body…'}</p>}
          </Canvas>
        )}
        {sex === 'male' && <Segmented<PelvisState> label="Penile state" value={preset.chosen} options={PELVIS_STATES} onChange={preset.choose} />}
        {away && <p className="notice away">{away}</p>}
        {size[0] > 0 && !away && zone && (
          <div className="zone" style={{ top: f.y + (high - zone.high) * f.scale, height: (zone.high - zone.low) * f.scale }}>
            {/* The body can be turned in the 3D view, so the mark would be in the wrong place there. */}
            {view !== 'body' && <i style={{ left: size[0] / 2 + zone.target[0] * f.scale, top: (zone.high - zone.target[1]) * f.scale }} />}
          </div>
        )}
        {size[0] > 0 && !away && (
          <div className="scan-line" role="slider" tabIndex={0} aria-label={line} aria-orientation="vertical" aria-valuemin={least} aria-valuemax={most} aria-valuenow={z} aria-valuetext={`${z} centimeters`}
            style={{ top: f.y + (high - z) * f.scale }}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag(e); }}
            onPointerMove={(e) => { if (e.buttons) drag(e); }} onKeyDown={keys}>
            <span>{z.toFixed(1)} cm</span>
          </div>
        )}
      </div>
      <div className="body-rest">
        <Segmented<Sex> label="Digital body" value={sex} options={SEXES} onChange={onSex} />
        {view === 'body' && (
          <div className="systems">
            {systems.map(([title, ids]) => <System key={title} title={title} ids={ids} visible={visible} toggle={toggle} />)}
          </div>
        )}
        <a className="explore" href="#/body">Explore anatomy</a>
      </div>
    </aside>
  );
}

function System({ title, ids, visible, toggle }: { title: string; ids: readonly OrganId[]; visible: ReadonlySet<OrganId>; toggle: (ids: readonly OrganId[], on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const count = ids.filter((id) => visible.has(id)).length;
  return (
    <section>
      <div className="system-head">
        <input type="checkbox" aria-label={`Show ${title}`} checked={count === ids.length} ref={(el) => { if (el) el.indeterminate = count > 0 && count < ids.length; }} onChange={() => toggle(ids, count < ids.length)} />
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{title}</button>
      </div>
      {open && <ul>{ids.map((id) => <li key={id}><label><input type="checkbox" checked={visible.has(id)} onChange={(e) => toggle([id], e.target.checked)} />{ORGANS[id].name}</label></li>)}</ul>}
    </section>
  );
}
