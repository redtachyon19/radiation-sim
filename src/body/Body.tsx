import { useMemo, useState } from 'react';
import { Canvas, fit } from '../shared/Canvas.tsx';
import { NumberField, Readouts } from '../shared/controls.tsx';
import { anatomyImage, cutPlane } from '../shared/planes.ts';
import { MATERIALS, WATER, linearAttenuationKev, materialIndex, type MaterialName } from './model/materials.ts';
import { ORGANS, ORGAN_IDS, organIndex, type OrganId } from './model/organs.ts';
import { BODY, buildBody } from './model/phantom.ts';
import { voxelize } from './model/voxels.ts';
import { BodyScene } from './rendering/BodyScene.tsx';

const LISTED = ORGAN_IDS.filter((id) => id !== 'tumor');
const GROUPS = [['Outside', 'surface'], ['Skeleton', 'skeleton'], ['Organs', 'organ']] as const;
const groupOf = (id: OrganId) => (ORGANS[id].group === 'target' ? 'organ' : ORGANS[id].group);
const MAIN: Partial<Record<OrganId, MaterialName>> = {
  body: 'muscle', skull: 'bone', spine: 'spongiosa', ribs: 'bone', pelvis: 'bone', femurs: 'spongiosa', brain: 'brain', brainstem: 'brain', eyes: 'water', cord: 'brain',
  airway: 'air', esophagus: 'soft', lungs: 'lung', heart: 'blood', liver: 'liver', stomach: 'water', spleen: 'liver', kidneys: 'muscle', bowel: 'soft', bladder: 'water', prostate: 'soft', rectum: 'soft',
};
const BOX = { nx: 110, ny: 70, nz: BODY.top / 0.4, d: 0.4, x0: -22, y0: -14, z0: 0 };

export default function Body() {
  const [visible, setVisible] = useState<ReadonlySet<OrganId>>(() => new Set(LISTED));
  const [selected, setSelected] = useState<string | null>(null);
  const [z, setZ] = useState(47);
  const shapes = useMemo(() => buildBody(), []);
  const volumes = useMemo(() => {
    const { organ } = voxelize(shapes, BOX);
    const count = new Float64Array(256);
    organ.forEach((o) => { count[o] += BOX.d ** 3; });
    return count;
  }, [shapes]);
  const image = useMemo(() => anatomyImage(cutPlane(shapes, BOX, 'axial', z)), [shapes, z]);
  const toggle = (ids: OrganId[], on: boolean) => setVisible((s) => { const n = new Set(s); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; });
  const organ = selected && selected in ORGANS ? (selected as OrganId) : null;
  const material = organ && MATERIALS[materialIndex(MAIN[organ] ?? 'soft')];

  return (
    <div className="lab">
      <aside className="panel left" aria-label="Layers">
        {GROUPS.map(([title, group]) => {
          const ids = LISTED.filter((id) => groupOf(id) === group);
          const all = ids.every((i) => visible.has(i));
          return (
            <section key={group}>
              <div className="section-head"><h2>{title}</h2>{ids.length > 1 && <button type="button" className="quiet" onClick={() => toggle(ids, !all)}>{all ? 'Hide all' : 'Show all'}</button>}</div>
              <ul className="layers">
                {ids.map((id) => (
                  <li key={id} className={selected === id ? 'on' : ''}>
                    <input type="checkbox" aria-label={`Show ${ORGANS[id].name}`} checked={visible.has(id)} onChange={(e) => toggle([id], e.target.checked)} />
                    <i style={{ background: ORGANS[id].color }} />
                    <button type="button" aria-pressed={selected === id} onClick={() => setSelected(selected === id ? null : id)}>{ORGANS[id].name}</button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        <section className="wip">
          <h2>Arms and legs</h2>
          <p className="hint"><b>Work in progress.</b> Drawn in grey for shape only. They hold no bones or tissue, and neither simulator can see them.</p>
        </section>
      </aside>
      <div className="stage">
        <BodyScene visible={visible} selected={selected} cut={z} whole focus={[0, 0, 22, 300]} onPick={(id) => setSelected(id)} />
        <p className="under hint">Drag to rotate, scroll to zoom, click a part to read about it.</p>
      </div>
      <aside className="panel right" aria-label="Details">
        <section className="plot organ">
          <h2>{organ ? ORGANS[organ].name : selected ?? 'Nothing selected'}</h2>
          <p>{organ ? ORGANS[organ].note : selected ? 'Work in progress. This part is only an outline for now.' : 'Click a part of the body, or a name in the list.'}</p>
        </section>
        {organ && material && (
          <Readouts items={[
            ['Volume', volumes[organIndex(organ)].toFixed(0), 'cm³'],
            ['Density', material.density < 0.01 ? material.density.toFixed(4) : material.density.toFixed(2), 'g/cm³'],
            ['CT number', (1000 * (linearAttenuationKev(material, 65) / linearAttenuationKev(WATER, 65) - 1)).toFixed(0), 'HU'],
          ]} />
        )}
        <section className="plot grow">
          <h2>Cross-section</h2>
          <Canvas label={`Cross-section of the body at ${z} centimetres`} paint={(ctx, w, h) => {
            const f = fit(w, h, image.width, image.height);
            ctx.drawImage(image, f.x, f.y, image.width * f.scale, image.height * f.scale);
          }} />
          <NumberField label="Height, cm" value={z} min={1} max={91} step={0.5} onChange={setZ} hint="Measured from the bottom of the pelvis. Seen from the feet, so the patient's left is on your right." />
        </section>
      </aside>
    </div>
  );
}
