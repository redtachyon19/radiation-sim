import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import type { Anatomy, Sex } from '../../body/model/anatomy.ts';
import { AIR } from '../../body/model/materials.ts';
import { surface } from '../../body/model/mesh.ts';
import type { OrganId } from '../../body/model/organs.ts';
import type { Extra } from '../../body/rendering/BodyScene.tsx';
import { gradient } from '../../shared/colorMaps.ts';
import { Check, NumberField, Readouts, Segmented } from '../../shared/controls.tsx';
import { LineChart } from '../../shared/LineChart.tsx';
import { ACCENT, SERIES } from '../../shared/theme.ts';
import type { Beam, Modality, Vec3 } from '../model/beam.ts';
import { buildPatient, caseById, organAt, tumorSite, type CaseId, type Patient } from '../model/cases.ts';
import { GOOD_PLANS, judge, startingPlan, type Recipe } from '../model/goals.ts';
import { DVH_POINTS, DVH_SPAN } from '../model/plan.ts';
import { PlaneView, structureName } from '../rendering/PlaneView.tsx';
import { TARGET_NOISE, useTreatment } from '../worker/client.ts';
import type { PlanRequest } from '../worker/protocol.ts';
import { Goals } from './Goals.tsx';

const BodyScene = lazy(() => import('../../body/rendering/BodyScene.tsx').then((m) => ({ default: m.BodyScene })));

type Source = 'fast' | 'montecarlo' | 'difference';
export type Request = Omit<PlanRequest, 'id'>;
const MAX_BEAMS = 6;
const other = (m: Modality): Modality => (m === 'photon' ? 'proton' : 'photon');
const PLURAL: Record<Modality, string> = { photon: 'Photons', proton: 'Protons' };
const ABOUT: Record<Modality, string> = {
  photon: 'High-energy X-rays. They pass right through the body, so several beams have to cross at the target.',
  proton: 'Heavy particles. They stop at a chosen depth, so almost nothing goes past the target.',
};

export function startingRequest(sex: Sex, id: CaseId): Request {
  const { photon, proton } = startingPlan(id);
  return { sex, case: id, modality: 'photon', beams: { photon: photon.beams, proton: proton.beams }, margins: { photon: photon.margin, proton: proton.margin } };
}

function beamSurfaces(patient: Patient, beams: Beam[], margin: number): Extra[] {
  const half = 2 + margin;
  return beams.filter((b) => b.weight > 0).map((b, i): Extra => {
    const t = (b.angle * Math.PI) / 180;
    const [x, y, z] = patient.case.isocenter;
    const corner = (s: number, along: number, k: number): number[] => {
      const r = half * (1 - along / 100);
      const [p, q] = [[-1, -1], [1, -1], [1, 1], [-1, 1]][k];
      return [x + Math.sin(t) * along + s * p * r * Math.cos(t), y - Math.cos(t) * along + s * p * r * Math.sin(t), z + q * r];
    };
    const positions = Float32Array.from([...[0, 1, 2, 3].flatMap((k) => corner(1, 45, k)), ...[0, 1, 2, 3].flatMap((k) => corner(1, -2, k))]);
    const indices = Uint32Array.from([0, 1, 2, 3].flatMap((k) => { const n = (k + 1) % 4; return [k, n, k + 4, n, n + 4, k + 4]; }));
    return { id: `beam-${i}`, surface: { positions, indices }, color: ACCENT, opacity: 0.22 };
  });
}

export function Treatment({ anatomy, request, onRequest, mode, onPlan, foot }: {
  anatomy: Anatomy; request: Request; onRequest: (f: (r: Request) => Request) => void; mode: 'plan' | 'check' | 'tank'; onPlan?: () => void; foot?: ReactNode;
}) {
  const { sex } = anatomy;
  const [position, setPosition] = useState<Vec3>(caseById(sex, request.case).isocenter);
  const [view, setView] = useState<'slices' | 'solid'>('slices');
  const [source, setSource] = useState<Source>('fast');
  const [active, setActive] = useState<number | null>(null);
  const [compare, setCompare] = useState(false);
  const { plan, monteCarlo, start, stop } = useTreatment(request);

  const patient = useMemo(() => buildPatient(anatomy, request.case), [anatomy, request.case]);
  const site = tumorSite(request.case);
  const detailed = useMemo(() => (request.case === 'water' ? null : { anatomy, tumor: site }), [anatomy, request.case, site]);
  const colors = useMemo(() => Object.fromEntries(patient.structures.map((s, i) => [s.id, SERIES[i]])), [patient]);
  const { modality } = request;
  const beams = request.beams[modality];
  const margin = request.margins[modality];
  const { prescription } = patient.case;
  const current = plan?.request.case === request.case ? plan : null;
  const settled = current?.request === request;

  const setBeams = (next: Beam[]) => onRequest((r) => ({ ...r, beams: { ...r.beams, [modality]: next } }));
  const edit = (i: number, change: Partial<Beam>) => setBeams(beams.map((b, k) => (k === i ? { ...b, ...change } : b)));

  const checked = mode !== 'plan' && !!monteCarlo.dose && settled;
  const shownSource: Source = checked ? source : 'fast';
  const dose = current ? (shownSource === 'montecarlo' ? monteCarlo.dose : current.dose) : null;
  const difference = useMemo(() => (shownSource === 'difference' && monteCarlo.dose && current
    ? monteCarlo.dose.map((v, i) => current.dose[i] - v) : null), [shownSource, monteCarlo.dose, current]);
  const structures = shownSource === 'montecarlo' && monteCarlo.assessment ? monteCarlo.assessment.structures : current?.sides[modality].structures;
  const rival = current?.sides[other(modality)].structures;

  const doseAxis = useMemo(() => Float64Array.from({ length: DVH_POINTS }, (_, i) => (i / (DVH_POINTS - 1)) * DVH_SPAN * prescription), [prescription]);
  const dvh = useMemo(() => [
    ...(structures ?? []).map((s) => ({ label: structureName(s.id), color: colors[s.id], values: s.volumeAbove })),
    ...(compare && rival ? rival.map((s) => ({ label: `${structureName(s.id)}, ${other(modality)}s`, color: colors[s.id], values: s.volumeAbove, dash: [5, 4] })) : []),
  ], [structures, rival, compare, colors, modality]);
  const depth = useMemo(() => (current ? (['photon', 'proton'] as const).map((m, i) => ({
    label: `${PLURAL[m]}${current.request.beams[m][0] ? ` at ${current.request.beams[m][0].angle}°` : ''}`, color: SERIES[i], values: current.sides[m].along,
  })) : []), [current]);

  const goal = useMemo(() => ({ organ: patient.case.target, title: '' }), [patient]);
  const visible = useMemo(() => new Set<OrganId>(['skin', patient.case.target, ...patient.case.watch, 'spine', 'skull']), [patient]);
  const extras = useMemo((): Extra[] => {
    if (view !== 'solid' || !dose) return [];
    const { grid: g } = patient.volume;
    const inside = dose.map((v, i) => (patient.volume.organ[i] === 255 ? 1 : 0.5 - v / prescription));
    return [
      { id: 'half', surface: surface(inside, [g.nx, g.ny, g.nz], g.d, [g.x0 + g.d / 2, g.y0 + g.d / 2, g.z0 + g.d / 2]), color: '#f0605d', opacity: 0.3 },
      ...beamSurfaces(patient, beams, margin),
    ];
  }, [view, dose, patient, prescription, beams, margin]);

  const probe = useMemo(() => {
    const g = patient.volume.grid;
    const [i, j, k] = [0, 1, 2].map((n) => Math.floor((position[n] - [g.x0, g.y0, g.z0][n]) / g.d));
    return Math.min(g.nz - 1, k) * g.nx * g.ny + Math.min(g.ny - 1, j) * g.nx + Math.min(g.nx - 1, i);
  }, [patient, position]);
  const probeOrgan = organAt(patient.volume, probe);
  const inAir = !probeOrgan || patient.volume.material[probe] === AIR;


  const editable = mode !== 'check';
  const goals = useMemo(() => (current ? judge(request.case, prescription, current.sides[modality].structures, current.sides[modality].hotSpot) : []), [current, modality]);
  const verified = useMemo(() => (monteCarlo.assessment ? judge(request.case, prescription, monteCarlo.assessment.structures, monteCarlo.assessment.hotSpot) : null), [monteCarlo.assessment]);
  const met = goals.filter((g) => g.met).length;
  const use = (m: Modality, { beams: b, margin: size }: Recipe) => { onRequest((r) => ({ ...r, modality: m, beams: { ...r.beams, [m]: b }, margins: { ...r.margins, [m]: size } })); setSource('fast'); };
  const good = request.case === 'water' ? null : GOOD_PLANS[request.case];
  const run = () => { if (monteCarlo.running) stop(); else { start(); setSource('montecarlo'); } };
  const planes = { patient, source: detailed, position, onMove: setPosition, dose, difference, colors };

  const radiation = (
    <section>
      <h2>Radiation</h2>
      <Segmented<Modality> label="Radiation type" value={modality} options={[['photon', 'Photons'], ['proton', 'Protons']]} onChange={(m) => { onRequest((r) => ({ ...r, modality: m })); setSource('fast'); }} />
      <p className="hint">{ABOUT[modality]}</p>
    </section>
  );
  const aim = (
    <section>
      <div className="section-head"><h2>Beams</h2>
        <button type="button" disabled={beams.length >= MAX_BEAMS} onClick={() => setBeams([...beams, { angle: (beams.length * 70 + 20) % 360, weight: 1 }])}>Add beam</button></div>
      <p className="hint">Drag the numbered handles around the patient, or set the angles here. 0° enters from the front.</p>
      <ol className="beams">
        {beams.map((b, i) => (
          <li key={i}>
            <NumberField label={`Beam ${i + 1}, degrees`} value={b.angle} min={0} max={355} step={5} onChange={(angle) => edit(i, { angle })} />
            <button type="button" className="quiet" aria-label={`Remove beam ${i + 1}`} disabled={beams.length < 2} onClick={() => setBeams(beams.filter((_, k) => k !== i))}>Remove</button>
          </li>
        ))}
      </ol>
      <NumberField label="Margin around the target, cm" value={margin} min={0} max={2} step={0.1} onChange={(v) => onRequest((r) => ({ ...r, margins: { ...r.margins, [modality]: v } }))} hint="Makes every beam a little wider than the target." />
      {beams.length > 1 && (
        <details><summary>Strength of each beam</summary>
          {beams.map((b, i) => <NumberField key={i} label={`Strength of beam ${i + 1}`} value={b.weight} min={0} max={3} step={0.1} onChange={(weight) => edit(i, { weight })} />)}
        </details>
      )}
    </section>
  );
  const along = (
    <>
      <div className="section-head"><h2>Dose along beam 1</h2><div className="legend">{depth.map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>)}</div></div>
      {current && <LineChart label="Dose along the first beam, photons and protons" x={current.distance} series={depth} xLabel="cm past the target center" yLabel="% of target" unit="%" />}
    </>
  );
  const numbers = (
    <details className="numbers"><summary>All the numbers</summary>
      <table className="data">
        <thead><tr><th>Gy</th><th>Average</th><th>Highest 2%</th><th>Average, your {other(modality)} plan</th></tr></thead>
        <tbody>{(structures ?? []).map((s, i) => (
          <tr key={s.id}><th scope="row"><i className="swatch" style={{ background: colors[s.id] }} />{structureName(s.id)}</th><td>{s.mean.toFixed(1)}</td><td>{s.high.toFixed(1)}</td><td>{rival?.[i].mean.toFixed(1)}</td></tr>
        ))}</tbody>
      </table>
      <h2>How much of each organ gets a dose</h2>
      <LineChart label="Dose-volume histogram" x={doseAxis} series={dvh} xLabel="Gy or more" yLabel="% of organ" yRange={[0, 102]} mark={prescription} unit="%" />
      <Check label={`Also show your ${other(modality)} plan, dashed`} checked={compare} onChange={setCompare} />
      {along}
      <p className="hint">Gaps are air, where no dose is shown.</p>
    </details>
  );
  const engine = (
    <div className="run">
      <button type="button" className={verified ? '' : 'primary'} disabled={!settled && !monteCarlo.running} onClick={run}>{monteCarlo.running ? 'Stop' : monteCarlo.dose ? 'Run again' : 'Follow the particles'}</button>
      <progress max={1} value={monteCarlo.noise ? Math.min(1, (TARGET_NOISE / monteCarlo.noise) ** 2) : 0} aria-label="Monte Carlo progress" />
      <p className="hint" role="status">{monteCarlo.batches || monteCarlo.running ? `${(monteCarlo.particles / 1e6).toFixed(1)} million particles, noise ${monteCarlo.noise ? `${monteCarlo.noise.toFixed(1)}%` : '–'}` : 'Usually takes less than a minute.'}</p>
    </div>
  );
  const agreement = monteCarlo.assessment && (
    <Readouts items={[['Points that agree', monteCarlo.assessment.agreement.passing.toFixed(1), '%'], ['Typical difference', monteCarlo.assessment.agreement.difference.toFixed(1), '%']]} />
  );

  return (
    <div className="work">
      <span className="sr" role="status">{settled ? 'Dose ready' : 'Calculating'}</span>
      <div className="viewport">
        <div className="toolbar">
          {request.case !== 'water' && <Segmented<'slices' | 'solid'> label="View" value={view} options={[['slices', 'Slices'], ['solid', '3D']]} onChange={setView} />}
          {checked && (
            <Segmented<Source> label="Dose engine" value={shownSource} options={view === 'solid' ? [['fast', 'Fast'], ['montecarlo', 'Monte Carlo']] : [['fast', 'Fast'], ['montecarlo', 'Monte Carlo'], ['difference', 'Difference']]} onChange={setSource} />
          )}
        </div>
        {view === 'slices' ? (
          <>
            <PlaneView name="axial" {...planes} beams={beams} active={active} onActive={setActive} onTurn={editable ? (i, angle) => edit(i, { angle }) : undefined} margin={margin} />
            <div className="planes"><PlaneView name="coronal" {...planes} /><PlaneView name="sagittal" {...planes} /></div>
          </>
        ) : (
          <Suspense fallback={<p className="notice">Loading 3D…</p>}>
            <BodyScene sex={sex} selected={goal} tumor={site} visible={visible} colors={colors} extras={extras} focus={[0, 0, patient.case.isocenter[2], 95]} />
          </Suspense>
        )}
        <div className="note key-row">
          {view === 'solid' ? <span>Red shell: everything that gets at least half the prescription. Yellow: beams.</span>
            : difference ? <span><b className="key" style={{ borderColor: SERIES[0] }}>Fast engine too high</b> and <b className="key" style={{ borderColor: SERIES[1] }}>too low</b>, full color at 10% of the prescription.</span> : (
              <>
                <span className="colorbar">0<i style={{ background: `linear-gradient(90deg, ${gradient('magma')})` }} />{(1.1 * prescription).toFixed(0)} Gy</span>
                <span>Thick white line: 95% of the prescription. Thin: 50%.</span>
              </>
            )}
          <span className="value">{inAir ? 'Air, no dose shown' : `${structureName(probeOrgan)}: ${dose ? dose[probe].toFixed(1) : '–'} Gy`}</span>
        </div>
      </div>
      {mode === 'plan' && (
        <aside className="column" aria-label="Treatment plan">
          <section>
            <h1>{!current ? 'Calculating the dose…' : met === goals.length ? 'This plan meets every goal' : `${met} of ${goals.length} goals met`}</h1>
            <p>{met === goals.length && current ? 'Try to keep it that way with fewer beams, or see what protons change.' : 'Move, add or weaken beams until every goal is met.'}</p>
            <Goals goals={goals} colors={colors} />
            {good && current && met < goals.length && <button type="button" onClick={() => use(modality, good[modality])}>Show me a good plan</button>}
          </section>
          {aim}
          {radiation}
          {numbers}
          {foot}
        </aside>
      )}
      {mode === 'check' && (
        <aside className="column" aria-label="Check the plan">
          <section>
            <h1>{!verified ? 'Can you trust this plan?' : verified.every((g) => g.met) ? 'The plan holds up' : `${verified.filter((g) => g.met).length} of ${verified.length} goals hold up`}</h1>
            {verified ? <p>These goals are judged again from the particles alone.</p>
              : <p>The dose so far came from a fast shortcut. Before treating anyone, a hospital checks it a second way. Here, that means following millions of single particles through the body, each bouncing at random.</p>}
            {engine}
          </section>
          {agreement}
          {agreement && <section><p className="hint">The fast engine against the particles. A point agrees when the two are within 3% of the prescription or 3 mm.</p></section>}
          <section>
            <h2>{verified ? 'Goals, checked' : 'Goals, from the fast engine'}</h2>
            <Goals goals={verified ?? goals} colors={colors} />
            {(verified ?? goals).some((g) => !g.met) && <button type="button" onClick={onPlan}>Fix the plan</button>}
          </section>
          {good && (
            <section>
              <h2>Same patient, {other(modality)}s</h2>
              <p>{ABOUT[other(modality)]}</p>
              <button type="button" onClick={() => { use(other(modality), good[other(modality)]); onPlan?.(); }}>Try {other(modality)}s</button>
            </section>
          )}
          {numbers}
          {foot}
        </aside>
      )}
      {mode === 'tank' && (
        <aside className="column" aria-label="Water tank">
          <section>
            <a className="back" href="#/experiments">All experiments</a>
            <h1>Where does a beam leave its dose?</h1>
            <p>A cube of water is how every real machine is measured. Compare the two curves: photons are strongest just inside the surface and fade slowly. Protons build up, peak at the target and stop.</p>
            {along}
          </section>
          {radiation}
          {aim}
          <section><h2>Check it particle by particle</h2>{engine}</section>
          {agreement}
        </aside>
      )}
    </div>
  );
}
