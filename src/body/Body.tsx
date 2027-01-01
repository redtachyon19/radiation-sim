import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { starting } from '../app/startup.ts';
import { Segmented } from '../shared/controls.tsx';
import ctImage from './images/ct.jpg';
import therapyImage from './images/therapy.jpg';
import { SEXES, type Sex } from './model/anatomy.ts';
import { ORGANS, ORGAN_IDS, type OrganGroup, type OrganId } from './model/organs.ts';
import { PELVIS_STATES, type PelvisSelection, type PelvisState } from './model/presets.ts';
import { HomeScene, still, type Preview } from './HomeScene.tsx';
import { FOV, type Inset, type Picked, type SkinStyle, type Sweat } from './rendering/BodyScene.tsx';
import { FOCUS } from './SharedBody.tsx';
import type { Spot } from './BodyCard.tsx';
import { System, systemsOf } from './System.tsx';
import { usePreset } from './usePreset.ts';

const groupOf = (id: OrganId): OrganGroup => (id === 'fat' ? 'outside' : ORGANS[id].group === 'target' ? 'organ' : ORGANS[id].group);
const LISTED = ORGAN_IDS.filter((id) => id !== 'tumor' && groupOf(id) !== 'filling');
const inGroup = (...groups: OrganGroup[]) => LISTED.filter((id) => groups.includes(groupOf(id)));

type View = 'half' | 'skin' | 'muscles' | 'skeleton' | 'organs';
const COVER: OrganId[] = ['skin', 'hair'];
const SWEAT: readonly (readonly [Sweat, string])[] = [['dry', 'Dry'], ['light', 'Light sweat'], ['wet', 'Wet']];
const shown = (...groups: OrganGroup[]) => inGroup(...groups).filter((id) => id !== 'linings');
const VIEWS: Record<View, { name: string; skin: SkinStyle; show: OrganId[] }> = {
  half: { name: 'Half', skin: 'half', show: [...COVER, ...shown('skeleton', 'organ', 'vessel')] },
  skin: { name: 'Skin', skin: 'solid', show: COVER },
  muscles: { name: 'Muscles', skin: 'solid', show: ['muscle', ...inGroup('skeleton'), 'eyes'] },
  skeleton: { name: 'Skeleton', skin: 'faint', show: ['skin', ...inGroup('skeleton')] },
  organs: { name: 'Organs', skin: 'faint', show: ['skin', ...shown('organ', 'vessel')] },
};

const WHOLE: typeof FOCUS = { female: [0, 0, 88, 400], male: FOCUS.male };

const SIMULATIONS = [
  { id: 'ct', href: '#/ct', image: ctImage, name: 'CT scan', about: 'Send X-rays through the body from hundreds of angles and watch a slice of it appear. Pick any height, change the dose and the voltage, and compare the scan with what is really there.' },
  { id: 'therapy', href: '#/therapy', image: therapyImage, name: 'Radiation therapy', about: 'Aim photon or proton beams at a tumor and see where the dose lands. Turn the beams, set the total dose, and check that the organs around it stay under their limits.' },
] as const;

const ANATOMY = new Set([...VIEWS.organs.show, ...inGroup('skeleton')]);
const HOME = new Set(VIEWS.half.show);
const ASSEMBLY = new Set<OrganId>([...HOME, 'muscle']);

export interface Flight { returning: 'ct' | 'therapy' | null; to: (Spot & { fade: (progress: number) => void }) | null }
const PATIENCE_MS = 8000;

export default function Body({ flight, onLanded, exploring, sex, onSex, z, pelvis, onPelvis }: { flight: Flight | null; onLanded: () => void; exploring: boolean; sex: Sex; onSex: (sex: Sex) => void; z: number } & PelvisSelection) {
  const [view, setView] = useState<View>('organs');
  const [visible, setVisible] = useState<ReadonlySet<OrganId>>(ANATOMY);
  const [selected, setSelected] = useState<Picked | null>(null);
  const [sweat, setSweat] = useState<Sweat>('dry');
  const [preview, setPreview] = useState<Preview | 'anatomy'>(null);
  const previewEvents = (id: NonNullable<typeof preview>) => ({
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') setPreview(id); },
    onPointerLeave: () => setPreview(null),
    onFocus: (e: React.FocusEvent) => { if (e.currentTarget.matches(':focus-visible')) setPreview(id); },
    onBlur: () => setPreview(null),
  });
  useLayoutEffect(() => {
    setPreview(null);
    setSelected(null);
    setView('organs');
    setVisible(ANATOMY);
  }, [exploring]);
  const [assembling, setAssembling] = useState(() => starting() && !exploring && !flight && !still());
  const assembly = assembling ? (opacity: number) => {
    cards.current?.style.setProperty('--assembly', String(opacity));
    if (opacity === 1) setAssembling(false);
  } : undefined;
  const preset = usePreset(pelvis, onPelvis);
  const systems = useMemo(() => systemsOf(sex), [sex]);
  const toggle = (ids: readonly OrganId[], on: boolean) => setVisible((s) => { const n = new Set(s); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; });
  const cards = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const view3d = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const [inset, setInset] = useState<Inset | null>(null);
  const returning = !!flight?.returning;
  const leaving = !!flight;
  const spot = flight?.to ?? null;
  useLayoutEffect(() => {
    if (leaving) return;
    const place = (glide: boolean) => {
      const side = (exploring ? panel : cards).current!;
      const [, , height, distance] = (exploring ? WHOLE : FOCUS)[sex];
      setInset({ left: getComputedStyle(side).position === 'absolute' ? side.offsetWidth : 0, height, distance, glide });
    };
    place(placed.current);
    placed.current = true;
    const resized = () => place(false);
    addEventListener('resize', resized);
    return () => removeEventListener('resize', resized);
  }, [exploring, leaving]);
  useLayoutEffect(() => {
    if (!spot) return;
    const stage = view3d.current!;
    const side = cards.current!;
    const homeLeft = getComputedStyle(side).position === 'absolute' ? side.offsetWidth : 0;
    const b = (stage.querySelector('.scene') ?? stage).getBoundingClientRect();
    setInset({
      left: 2 * (spot.x - b.left) - b.width, down: 2 * (spot.y - b.top) - b.height,
      height: spot.height, distance: b.height / (2 * spot.scale * Math.tan((FOV * Math.PI) / 360)),
      front: true, glide: true, homeLeft: returning ? homeLeft : undefined,
      onFrame(progress) {
        spot.fade(progress);
        if (returning) side.style.setProperty('--return', String(progress));
        if (progress === 1) onLanded();
      },
    });
  }, [spot, returning]);
  useEffect(() => {
    if (!leaving || spot) return;
    const timer = setTimeout(onLanded, PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [leaving, spot]);
  const demo = exploring || leaving || assembling ? null : preview;
  const anatomy = demo === 'anatomy';
  const skin = exploring ? VIEWS[view].skin : anatomy ? VIEWS.organs.skin : demo || leaving ? 'half' : 'solid';
  const layers = exploring ? visible : anatomy ? ANATOMY : assembling ? ASSEMBLY : HOME;
  const organ = selected && ORGANS[selected.organ];

  return (
    <div className={`home ${assembling ? 'assembling' : ''} ${exploring ? 'exploring' : ''} ${returning ? 'returning' : leaving ? 'leaving' : ''}`}>
      <div ref={view3d} className="home-stage" data-preview={demo ?? undefined} data-skin={skin}>
        <HomeScene assembly={assembly} inset={inset} preview={demo === 'anatomy' ? null : demo} z={z} sweat={sweat} sex={sex} visible={layers} selected={anatomy ? null : selected} skin={skin} preset={sex === 'male' ? preset.at : null} focus={FOCUS[sex]} onPick={setSelected} />
        <div className="picked" aria-live="polite">
          {organ ? <><h2>{selected.organ === 'skin' ? organ.name : selected.title || organ.name}</h2><p>{organ.note}</p></> : <p>Drag to turn. Click any part to read about it.</p>}
        </div>
      </div>
      <div ref={cards} inert={returning || assembling} className="home-side">
        <nav className="simulations" aria-label="Simulations">
          {SIMULATIONS.map(({ id, href, image, name, about }, i) => (
            <a key={id} href={href} className={preview === id ? 'on' : ''} {...previewEvents(id)}>
              <img src={image} alt="" />
              <div><h2><b>{i + 1}</b> {name}</h2><p>{about}</p></div>
            </a>
          ))}
        </nav>
        <a className="explore" href="#/body" {...previewEvents('anatomy')}>Explore anatomy</a>
      </div>
      <aside ref={panel} className="chooser" aria-label="Body">
        <Segmented<Sex> label="Digital body" value={sex} options={SEXES} onChange={onSex} />
        <Segmented<View> label="View" value={view} options={(Object.keys(VIEWS) as View[]).map((v) => [v, VIEWS[v].name] as const)}
          onChange={(v) => { setView(v); setVisible(new Set(VIEWS[v].show)); setSelected(null); }} />
        {sex === 'female' && VIEWS[view].skin !== 'faint' && visible.has('skin') && <Segmented<Sweat> label="Sweat" value={sweat} options={SWEAT} onChange={setSweat} />}
        {sex === 'male' && <Segmented<PelvisState> label="Penile state" value={preset.chosen} options={PELVIS_STATES} onChange={preset.choose} />}
        <div className="systems">
          {systems.map(([title, ids]) => <System key={title} title={title} ids={ids} visible={visible} toggle={toggle} />)}
        </div>
      </aside>
    </div>
  );
}
