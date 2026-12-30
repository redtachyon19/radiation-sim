import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, fit } from '../shared/Canvas.tsx';
import { NumberField, Readouts, Segmented } from '../shared/controls.tsx';
import { anatomyImage, cutPlane } from '../shared/planes.ts';
import { EXTENT, HALF_WIDTH, measure, type Sex } from './model/anatomy.ts';
import { MATERIALS, WATER, linearAttenuationKev, materialIndex, type MaterialName } from './model/materials.ts';
import { ORGANS, ORGAN_IDS, belongsTo, organIndex, type OrganGroup, type OrganId } from './model/organs.ts';
import { BodyScene, type Picked, type SkinStyle, type Sweat } from './rendering/BodyScene.tsx';
import { loadPresets } from './load.ts';
import { useAnatomy } from './useAnatomy.ts';

const groupOf = (id: OrganId): OrganGroup => (id === 'fat' ? 'outside' : ORGANS[id].group === 'target' ? 'organ' : ORGANS[id].group);
const LISTED = ORGAN_IDS.filter((id) => id !== 'tumor' && groupOf(id) !== 'filling');
const inGroup = (...groups: OrganGroup[]) => LISTED.filter((id) => groups.includes(groupOf(id)));
const GROUPS = [['Outside', 'outside'], ['Skeleton', 'skeleton'], ['Organs', 'organ'], ['Vessels, nerves and lymph', 'vessel']] as const;
const MAIN: Partial<Record<OrganId, MaterialName>> = {
  skin: 'skin', skull: 'bone', spine: 'spongiosa', ribs: 'bone', cartilage: 'cartilage', pelvis: 'spongiosa', femurs: 'bone', legs: 'bone', arms: 'bone', brain: 'brain', brainstem: 'brain',
  eyes: 'water', cord: 'brain', airway: 'air', lungs: 'lung', heart: 'blood', liver: 'liver', gallbladder: 'water', stomach: 'water', spleen: 'liver',
  kidneys: 'muscle', bladder: 'water', arteries: 'blood', veins: 'blood', muscle: 'muscle', fat: 'fat',
};
const BOX = { nx: 700, ny: 330, nz: 1, d: 0.1, x0: -HALF_WIDTH, y0: -16.5, z0: 0 };

type View = 'half' | 'skin' | 'muscles' | 'skeleton' | 'organs';
const COVER: OrganId[] = ['skin', 'hair'];
const SWEAT: readonly (readonly [Sweat, string])[] = [['dry', 'Dry'], ['light', 'Light sweat'], ['wet', 'Wet']];
/** These cover what lies behind them, so a view starts without them. */
const shown = (...groups: OrganGroup[]) => inGroup(...groups).filter((id) => id !== 'linings');
const VIEWS: Record<View, { name: string; skin: SkinStyle; show: OrganId[] }> = {
  half: { name: 'Half', skin: 'half', show: [...COVER, ...shown('skeleton', 'organ', 'vessel')] },
  skin: { name: 'Skin', skin: 'solid', show: COVER },
  muscles: { name: 'Muscles', skin: 'solid', show: ['muscle', ...inGroup('skeleton'), 'eyes'] },
  skeleton: { name: 'Skeleton', skin: 'faint', show: ['skin', ...inGroup('skeleton')] },
  organs: { name: 'Organs', skin: 'faint', show: ['skin', ...shown('organ', 'vessel')] },
};

const ABOUT: Record<Sex, string> = {
  female: 'An adult woman, built from more than 900 separate parts. Click one, or a name in the list.',
  male: 'The hips of an adult man, from just under the ribs to the upper thighs. It shows the organs that a woman does not have. Click a part, or a name in the list.',
};

type Preset = '1' | '2';
const PRESETS: readonly (readonly [Preset, string])[] = [['1', 'Preset 1'], ['2', 'Preset 2']];

/** The chosen resting preset, and where the body is on its way there: 0 is preset 1 and 1 is preset 2. It takes about a second, starting and ending softly. */
function usePreset() {
  const [chosen, setChosen] = useState<Preset>('1');
  const [at, setAt] = useState(0);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const choose = (preset: Preset) => {
    setChosen(preset);
    cancelAnimationFrame(frame.current);
    const [from, goal] = [at, preset === '2' ? 1 : 0];
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setAt(goal); return; }
    const begin = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, now - begin) / 1100);
      setAt(from + (goal - from) * t * t * (3 - 2 * t));
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  return { chosen, at, choose };
}

export default function Body({ sex }: { sex: Sex }) {
  const { anatomy, failed } = useAnatomy(sex);
  const [low, high] = EXTENT[sex];
  const [view, setView] = useState<View>('half');
  const [visible, setVisible] = useState<ReadonlySet<OrganId>>(() => new Set(VIEWS.half.show));
  const [selected, setSelected] = useState<Picked | null>(null);
  const [sweat, setSweat] = useState<Sweat>('dry');
  const [z, setZ] = useState(sex === 'male' ? 88.9 : 120.2);
  const preset = usePreset();
  const [scanned, setScanned] = useState(true);
  useEffect(() => { if (sex === 'male') loadPresets().then((p) => setScanned(p.scanned), () => {}); }, [sex]);
  const contents = useMemo(() => anatomy && measure(anatomy), [anatomy]);
  const image = useMemo(() => anatomy && anatomyImage(cutPlane({ anatomy, arms: true }, BOX, 'axial', z)), [anatomy, z]);
  const toggle = (ids: OrganId[], on: boolean) => setVisible((s) => { const n = new Set(s); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; });
  const choose = (id: OrganId) => setSelected(selected?.organ === id ? null : { organ: id, title: '' });
  const organ = selected?.organ ?? null;
  const material = organ && organ !== 'hair' ? MATERIALS[materialIndex(MAIN[organ] ?? 'soft')] : null;
  const total = contents ? contents.mass.reduce((a, b) => a + b, 0) : 0;
  const share = (id: OrganId) => `${((100 * contents!.mass[organIndex(id)]) / total).toFixed(0)}`;
  const heading = !selected ? (sex === 'male' ? 'The male pelvis' : 'The whole body') : selected.title && selected.organ !== 'skin' && selected.title !== ORGANS[selected.organ].name ? selected.title : ORGANS[selected.organ].name;

  return (
    <div className="lab">
      <aside className="panel left" aria-label="Layers">
        {GROUPS.map(([title, group]) => {
          const ids = inGroup(group).filter((id) => belongsTo(id, sex));
          const all = ids.every((i) => visible.has(i));
          return (
            <section key={group}>
              <div className="section-head"><h2>{title}</h2><button type="button" className="quiet" aria-label={`${all ? 'Hide' : 'Show'} all: ${title}`} onClick={() => toggle(ids, !all)}>{all ? 'Hide all' : 'Show all'}</button></div>
              <ul className="layers">
                {ids.map((id) => (
                  <li key={id} className={organ === id ? 'on' : ''}>
                    <input type="checkbox" aria-label={`Show ${ORGANS[id].name}`} checked={visible.has(id)} onChange={(e) => toggle([id], e.target.checked)} />
                    <i style={{ background: ORGANS[id].color }} />
                    <button type="button" aria-pressed={organ === id} onClick={() => choose(id)}>{ORGANS[id].name}</button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </aside>
      <div className="stage">
        <div className="toolbar">
          <Segmented<View> label="View" value={view} options={(Object.keys(VIEWS) as View[]).map((v) => [v, VIEWS[v].name] as const)}
            onChange={(v) => { setView(v); setVisible(new Set(VIEWS[v].show)); setSelected(null); }} />
          {sex === 'female' && VIEWS[view].skin !== 'faint' && visible.has('skin') && <Segmented<Sweat> label="Sweat" value={sweat} options={SWEAT} onChange={setSweat} />}
          {sex === 'male' && <Segmented<Preset> label="Resting shape" value={preset.chosen} options={PRESETS} onChange={preset.choose} />}
        </div>
        <BodyScene sex={sex} visible={visible} selected={selected} skin={VIEWS[view].skin} sweat={sweat} preset={sex === 'male' ? preset.at : null} cut={z} focus={sex === 'male' ? [0, -1, 89, 108] : [0, 0, 92, 425]} onPick={setSelected} />
        <p className="under hint">Drag to rotate, scroll to zoom, right-drag to move. Click a part to read about it.</p>
      </div>
      <aside className="panel right" aria-label="Details">
        <section className="plot organ">
          <h2>{heading}</h2>
          <p>{organ ? ORGANS[organ].note : ABOUT[sex]}</p>
        </section>
        {contents && !organ && (
          <Readouts items={[
            [low ? 'Length' : 'Height', (high - low).toFixed(0), 'cm'], ['Weight', (total / 1000).toFixed(0), 'kg'], ['Muscle', share('muscle'), '%'],
          ]} />
        )}
        {contents && organ && material && contents.volume[organIndex(organ)] > 0 && (
          <Readouts items={[
            [organ === 'muscle' ? 'All muscles' : 'Volume', contents.volume[organIndex(organ)].toFixed(0), 'cm³'],
            ['Density', material.density < 0.01 ? material.density.toFixed(4) : material.density.toFixed(2), 'g/cm³'],
            ['CT number', (1000 * (linearAttenuationKev(material, 65) / linearAttenuationKev(WATER, 65) - 1)).toFixed(0), 'HU'],
          ]} />
        )}
        <section className="plot grow">
          <h2>Cross-section</h2>
          <Canvas label={`Cross-section of the body at ${z} centimeters`} paint={(ctx, w, h) => {
            if (!image) return;
            const f = fit(w, h, image.width, image.height);
            ctx.drawImage(image, f.x, f.y, image.width * f.scale, image.height * f.scale);
          }}>{failed && <p className="notice">The body could not be loaded. Reload the page to try again.</p>}</Canvas>
          <NumberField label="Height, cm" value={z} min={low + 1} max={Math.floor(high)} step={0.5} onChange={setZ} hint="Measured from the soles of the feet. Seen from the feet, so the patient's left is on your right." />
          {sex === 'male' && <p className="hint">{scanned ? 'This and the CT scan use preset 1.' : 'Preset 1 has changed since the CT scan was built. To update it, run: npm run data:male'}</p>}
        </section>
      </aside>
    </div>
  );
}
