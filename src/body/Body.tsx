import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { starting } from '../app/startup.ts';
import { Segmented } from '../shared/controls.tsx';
import ctImage from './images/ct.jpg';
import therapyImage from './images/therapy.jpg';
import { SEXES, type Sex } from './model/anatomy.ts';
import { ORGANS, ORGAN_IDS, type OrganGroup, type OrganId } from './model/organs.ts';
import { PELVIS_STATES, type PelvisSelection, type PelvisState } from './model/presets.ts';
import { HomeScene, still, type Preview } from './HomeScene.tsx';
import { type Inset, type Picked, type SkinStyle, type Sweat } from './rendering/BodyScene.tsx';
import { FOCUS } from './SharedBody.tsx';
import { System, systemsOf } from './System.tsx';
import { usePreset } from './usePreset.ts';

const groupOf = (id: OrganId): OrganGroup => (id === 'fat' ? 'outside' : ORGANS[id].group === 'target' ? 'organ' : ORGANS[id].group);
const LISTED = ORGAN_IDS.filter((id) => id !== 'tumor' && groupOf(id) !== 'filling');
const inGroup = (...groups: OrganGroup[]) => LISTED.filter((id) => groups.includes(groupOf(id)));

type View = 'half' | 'skin' | 'transparent';
const SWEAT: readonly (readonly [Sweat, string])[] = [['dry', 'Dry'], ['light', 'Light sweat'], ['wet', 'Wet']];
const shown = (...groups: OrganGroup[]) => inGroup(...groups).filter((id) => id !== 'linings');
const VIEWS: Record<View, { name: string; skin: SkinStyle }> = {
  half: { name: 'Half', skin: 'half' },
  skin: { name: 'Skin', skin: 'solid' },
  transparent: { name: 'Transparent', skin: 'faint' },
};

const HOME_FOCUS: typeof FOCUS = { female: [0, 0, 125, 262], male: FOCUS.male };
const WHOLE: typeof FOCUS = { female: [0, 0, 88, 400], male: FOCUS.male };

const SIMULATIONS = [
  { id: 'ct', href: '#/ct', image: ctImage, name: 'CT scan', about: 'Send X-rays through the body from hundreds of angles and watch a slice of it appear. Pick any height, change the dose and the voltage, and compare the scan with what is really there.' },
  { id: 'therapy', href: '#/therapy', image: therapyImage, name: 'Radiation therapy', about: 'Aim photon or proton beams at a tumor and see where the dose lands. Turn the beams, set the total dose, and check that the organs around it stay under their limits.' },
] as const;

const ANATOMY = new Set<OrganId>(['skin', ...shown('skeleton', 'organ', 'vessel')]);
const HOME = new Set<OrganId>([...ANATOMY, 'hair']);
const ASSEMBLY = new Set<OrganId>([...HOME, 'muscle']);

export default function Body({ labFading, flight, onLanded, exploring, sex, onSex, z, pelvis, onPelvis }: { labFading: boolean; flight: 'leaving' | 'returning' | null; onLanded: () => void; exploring: boolean; sex: Sex; onSex: (sex: Sex) => void; z: number } & PelvisSelection) {
  const [view, setView] = useState<View>('transparent');
  // Keep explicit choices separate from the view's default hair visibility.
  const [choices, setChoices] = useState<ReadonlyMap<OrganId, boolean>>(() => new Map());
  const visible = useMemo(() => {
    const layers = new Set(view === 'transparent' ? ANATOMY : HOME);
    for (const [id, on] of choices) {
      if (on) layers.add(id);
      else layers.delete(id);
    }
    return layers;
  }, [choices, view]);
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
    setChoices(new Map());
    setView('transparent');
  }, [exploring]);
  const [assembling, setAssembling] = useState(() => starting() && !exploring && !flight && !still());
  const assembly = assembling ? (opacity: number) => {
    cards.current?.closest<HTMLElement>('.app')?.style.setProperty('--assembly', String(opacity));
    if (opacity === 1) setAssembling(false);
  } : undefined;
  const preset = usePreset(pelvis, onPelvis);
  const systems = useMemo(() => systemsOf(sex), [sex]);
  const toggle = (ids: readonly OrganId[], on: boolean) => setChoices((previous) => {
    const next = new Map(previous);
    for (const id of ids) next.set(id, on);
    return next;
  });
  const cards = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const view3d = useRef<HTMLDivElement>(null);
  const previousExploring = useRef(exploring);
  const [inset, setInset] = useState<Inset | null>(null);
  const exiting = flight === 'leaving';
  useLayoutEffect(() => {
    if (exiting) return;
    const place = (glide: boolean) => {
      const side = (exploring ? panel : cards).current!;
      const [, , height, distance] = (exploring ? WHOLE : HOME_FOCUS)[sex];
      setInset({ left: getComputedStyle(side).position === 'absolute' ? side.offsetWidth : 0, height, distance, glide });
    };
    // Only a change between home and anatomy should move the camera.
    place(previousExploring.current !== exploring);
    previousExploring.current = exploring;
    const resized = () => place(false);
    addEventListener('resize', resized);
    return () => removeEventListener('resize', resized);
  }, [exploring, exiting]);
  useLayoutEffect(() => {
    if (!flight) return;
    const slide = view3d.current!.animate(
      [{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(12%)', opacity: 0 }],
      { duration: 440, delay: exiting ? 0 : 160, direction: exiting ? 'normal' : 'reverse', easing: 'cubic-bezier(.45, 0, .25, 1)', fill: 'both' },
    );
    slide.onfinish = onLanded;
    return () => slide.cancel();
  }, [flight]);
  const demo = exploring || flight || assembling ? null : preview;
  const anatomy = demo === 'anatomy';
  const skin = exploring ? VIEWS[view].skin : anatomy ? VIEWS.transparent.skin : demo || exiting || labFading ? 'half' : 'solid';
  const layers = exploring ? visible : anatomy ? ANATOMY : assembling ? ASSEMBLY : HOME;
  const organ = selected && ORGANS[selected.organ];

  return (
    <div className={`home ${assembling ? 'assembling' : ''} ${exploring ? 'exploring' : ''} ${flight ?? ''}`}>
      <div ref={view3d} className="home-stage" data-preview={demo ?? undefined} data-skin={skin}>
        <HomeScene exploring={exploring} paused={exiting} anatomyPreview={anatomy} assembly={assembly} inset={inset} preview={anatomy ? null : demo} z={z} sweat={sweat} sex={sex} visible={layers} selected={anatomy ? null : selected} skin={skin} preset={sex === 'male' ? preset.at : null} focus={HOME_FOCUS[sex]} onPick={setSelected} />
        <div className="picked" aria-live="polite">
          {organ ? <><h2>{selected.organ === 'skin' ? organ.name : selected.title || organ.name}</h2><p>{organ.note}</p></> : <p>Drag to turn. Click any part to read about it.</p>}
        </div>
      </div>
      <div ref={cards} inert={!!flight || assembling} className="home-side">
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
          onChange={(v) => { setView(v); setSelected(null); }} />
        {sex === 'female' && VIEWS[view].skin !== 'faint' && visible.has('skin') && <Segmented<Sweat> label="Sweat" value={sweat} options={SWEAT} onChange={setSweat} />}
        {sex === 'male' && <Segmented<PelvisState> label="Penile state" value={preset.chosen} options={PELVIS_STATES} onChange={preset.choose} />}
        <div className="systems">
          {systems.map(([title, ids]) => <System key={title} title={title} ids={ids} visible={visible} toggle={toggle} />)}
        </div>
      </aside>
    </div>
  );
}
