import { useMemo, useState, type ReactNode } from 'react';
import { MATERIALS, WATER, linearAttenuationKev, materialIndex, type MaterialName } from '../body/model/materials.ts';
import { ORGANS, ORGAN_IDS, type OrganGroup, type OrganId } from '../body/model/organs.ts';
import { BodyScene, type Picked, type SkinStyle } from '../body/rendering/BodyScene.tsx';
import { Readouts, Segmented } from '../shared/controls.tsx';
import { SERIES } from '../shared/theme.ts';
import { caseById, tumorSite } from '../therapy/model/cases.ts';
import type { PatientCase } from './patients.ts';

const inGroup = (...groups: OrganGroup[]) => ORGAN_IDS.filter((id) => id !== 'tumor' && groups.includes(ORGANS[id].group === 'target' ? 'organ' : ORGANS[id].group));
type View = 'tumor' | 'organs' | 'skeleton' | 'muscles' | 'skin';
const VIEWS: Record<Exclude<View, 'tumor'>, { name: string; skin: SkinStyle; show: OrganId[] }> = {
  organs: { name: 'Organs', skin: 'faint', show: ['skin', ...inGroup('organ', 'vessel')] },
  skeleton: { name: 'Skeleton', skin: 'faint', show: ['skin', ...inGroup('skeleton')] },
  muscles: { name: 'Muscles', skin: 'solid', show: ['muscle', ...inGroup('skeleton'), 'eyes'] },
  skin: { name: 'Skin', skin: 'solid', show: ['skin', 'hair'] },
};
const MADE_OF: Partial<Record<OrganId, MaterialName>> = {
  skin: 'skin', skull: 'bone', spine: 'spongiosa', ribs: 'bone', pelvis: 'spongiosa', femurs: 'bone', legs: 'bone', arms: 'bone', brain: 'brain', brainstem: 'brain',
  eyes: 'water', cord: 'brain', airway: 'air', lungs: 'lung', heart: 'blood', liver: 'liver', gallbladder: 'water', stomach: 'water', spleen: 'liver',
  kidneys: 'muscle', bladder: 'water', arteries: 'blood', veins: 'blood', muscle: 'muscle',
};

export function Problem({ patient, foot }: { patient: PatientCase; foot: ReactNode }) {
  const { sex } = patient;
  const treatment = caseById(sex, patient.case);
  const site = tumorSite(patient.case);
  const [view, setView] = useState<View>('tumor');
  const target: Picked = { organ: treatment.target, title: '' };
  const [selected, setSelected] = useState<Picked | null>(target);
  const close = view === 'tumor';
  const nearby = [treatment.target, ...treatment.watch];
  const colors = useMemo(() => Object.fromEntries(nearby.map((id, i) => [id, SERIES[i]])), [treatment]);
  const visible = useMemo(() => new Set<OrganId>(close
    ? ['skin', treatment.target, ...treatment.watch, 'spine', 'skull', ...(patient.case === 'breast' || patient.case === 'lung' ? [] : ['pelvis' as const])]
    : [treatment.target, ...VIEWS[view].show]), [view, treatment]);
  const organ = selected?.organ ?? null;
  const material = organ && organ !== 'hair' ? MATERIALS[materialIndex(MADE_OF[organ] ?? 'soft')] : null;
  const pickView = (v: View) => { setView(v); setSelected(v === 'tumor' ? target : null); };

  return (
    <div className="work">
      <div className="viewport">
        <div className="toolbar">
          <Segmented<View> label="View" value={view} options={[['tumor', 'Tumor'], ...Object.entries(VIEWS).map(([id, v]) => [id as View, v.name] as const)]} onChange={pickView} />
        </div>
        <BodyScene key={close ? 'close' : 'whole'} sex={sex} tumor={site} visible={visible} selected={selected} colors={close ? colors : { [treatment.target]: SERIES[0] }}
          skin={close ? 'faint' : VIEWS[view].skin} focus={close ? [0, 0, treatment.isocenter[2], 95] : [0, 0, 84, 385]} onPick={setSelected} />
        <p className="note">Drag to turn the body, scroll to zoom. Click a part to read about it.</p>
      </div>
      <aside className="column" aria-label="The problem">
        <section>
          <h1>{patient.headline}</h1>
          <p>{patient.problem}</p>
          <p>Radiation can destroy it without surgery. It harms healthy cells too, so the task is to hit the target hard and everything else as little as possible.</p>
        </section>
        <section>
          <h2>What is at stake</h2>
          <ul className="stakes">
            {nearby.map((id, i) => (
              <li key={id}><button type="button" aria-pressed={organ === id} onClick={() => { if (!close) setView('tumor'); setSelected(organ === id ? null : { organ: id, title: '' }); }}>
                <i style={{ background: colors[id] }} /><span><b>{ORGANS[id].name}</b><small>{i === 0 ? `The target. It should get ${treatment.prescription} Gy.` : ORGANS[id].note}</small></span>
              </button></li>
            ))}
          </ul>
        </section>
        {organ && !nearby.includes(organ) && (
          <section><h2>{selected!.title && organ !== 'skin' ? selected!.title : ORGANS[organ].name}</h2><p>{ORGANS[organ].note}</p></section>
        )}
        {material && (
          <Readouts items={[
            ['Density', material.density < 0.01 ? material.density.toFixed(4) : material.density.toFixed(2), 'g/cm³'],
            ['On a CT scan', (1000 * (linearAttenuationKev(material, 65) / linearAttenuationKev(WATER, 65) - 1)).toFixed(0).replace('-', '−'), 'HU'],
          ]} />
        )}
        {foot}
      </aside>
    </div>
  );
}
