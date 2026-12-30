import { lazy, Suspense, useMemo, useState } from 'react';
import { AIR } from '../../body/model/materials.ts';
import type { OrganId } from '../../body/model/organs.ts';
import { surface } from '../../body/model/mesh.ts';
import type { Anatomy, Sex } from '../../body/model/anatomy.ts';
import type { Extra } from '../../body/rendering/BodyScene.tsx';
import { useAnatomy } from '../../body/useAnatomy.ts';
import { gradient } from '../../shared/colorMaps.ts';
import { Check, NumberField, PresetList, Readouts, Segmented } from '../../shared/controls.tsx';
import { LineChart } from '../../shared/LineChart.tsx';
import { SERIES } from '../../shared/theme.ts';
import type { Beam, Modality, Vec3 } from '../model/beam.ts';
import { CASES, buildPatient, caseById, organAt, tumorSite, type CaseId, type Patient } from '../model/cases.ts';
import { DEFAULT_MARGIN, DVH_POINTS, DVH_SPAN } from '../model/plan.ts';
import { PlaneView, structureName } from '../rendering/PlaneView.tsx';
import { TARGET_NOISE, useTreatment } from '../worker/client.ts';
import type { PlanRequest } from '../worker/protocol.ts';

const BodyScene = lazy(() => import('../../body/rendering/BodyScene.tsx').then((m) => ({ default: m.BodyScene })));

type Source = 'fast' | 'montecarlo' | 'difference';
const MAX_BEAMS = 6;
const other = (m: Modality): Modality => (m === 'photon' ? 'proton' : 'photon');
const PLURAL: Record<Modality, string> = { photon: 'Photons', proton: 'Protons' };

const initial = (sex: Sex, id: CaseId): Omit<PlanRequest, 'id'> => ({ sex, case: id, modality: 'photon', beams: caseById(sex, id).beams, margins: DEFAULT_MARGIN });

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
    return { id: `beam-${i}`, surface: { positions, indices }, color: '#53DDBD', opacity: 0.2 };
  });
}

export function Planner({ sex }: { sex: Sex }) {
  const { anatomy, failed } = useAnatomy(sex);
  if (failed) return <p className="loading">The body could not be loaded. Reload the page to try again.</p>;
  return anatomy ? <Workspace anatomy={anatomy} /> : <p className="loading">Loading the body…</p>;
}

function Workspace({ anatomy }: { anatomy: Anatomy }) {
  const { sex } = anatomy;
  const [request, setRequest] = useState(() => initial(sex, CASES[sex][0].id));
  const [position, setPosition] = useState<Vec3>(CASES[sex][0].isocenter);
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

  const setBeams = (next: Beam[]) => setRequest((r) => ({ ...r, beams: { ...r.beams, [modality]: next } }));
  const edit = (i: number, change: Partial<Beam>) => setBeams(beams.map((b, k) => (k === i ? { ...b, ...change } : b)));

  const shownSource: Source = monteCarlo.dose && settled ? source : 'fast';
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
  const targetStats = structures?.[0];
  const body = current ? current.sides : null;

  const planes = { patient, source: detailed, position, onMove: setPosition, dose, difference, colors };
  return (
    <div className="lab">
      <aside className="panel left" aria-label="Treatment plan">
        <section>
          <h2>Patient</h2>
          <PresetList items={CASES[sex]} value={request.case} onPick={(id) => { setRequest({ ...initial(sex, id), modality }); setPosition(caseById(sex, id).isocenter); setSource('fast'); if (id === 'water') setView('slices'); }} />
        </section>
        <section>
          <h2>Radiation</h2>
          <Segmented<Modality> label="Radiation type" value={modality} options={[['photon', 'Photons'], ['proton', 'Protons']]} onChange={(m) => { setRequest((r) => ({ ...r, modality: m })); setSource('fast'); }} />
          <p className="hint">{modality === 'photon' ? 'X-rays from a 6 MV machine. They pass right through the body.' : 'Heavy particles that stop at a chosen depth and give most of their dose there.'}</p>
          <NumberField label="Margin around target, cm" value={margin} min={0} max={2} step={0.1} onChange={(v) => setRequest((r) => ({ ...r, margins: { ...r.margins, [modality]: v } }))} />
        </section>
        <section>
          <div className="section-head"><h2>Beams</h2>
            <button type="button" className="quiet" disabled={beams.length >= MAX_BEAMS} onClick={() => setBeams([...beams, { angle: (beams.length * 70 + 20) % 360, weight: 1 }])}>Add beam</button></div>
          <ol className="beams">
            {beams.map((b, i) => (
              <li key={i}>
                <div className="section-head"><b>Beam {i + 1}</b><button type="button" className="quiet" aria-label={`Remove beam ${i + 1}`} disabled={beams.length < 2} onClick={() => setBeams(beams.filter((_, k) => k !== i))}>Remove</button></div>
                <NumberField label={`Angle ${i + 1}, degrees`} value={b.angle} min={0} max={355} step={5} onChange={(angle) => edit(i, { angle })} />
                <NumberField label={`Share ${i + 1}`} value={b.weight} min={0} max={3} step={0.1} onChange={(weight) => edit(i, { weight })} />
              </li>
            ))}
          </ol>
          <p className="hint">0° enters from the front, 90° from the patient's left. You can also drag the numbered handles.</p>
        </section>
      </aside>
      <div className="stage">
        <div className="toolbar">
          <Segmented<'slices' | 'solid'> label="View" value={view} options={request.case === 'water' ? [['slices', 'Slices']] : [['slices', 'Slices'], ['solid', '3D']]} onChange={setView} />
          {monteCarlo.dose && settled && (
            <Segmented<Source> label="Dose engine" value={shownSource} options={view === 'solid' ? [['fast', 'Fast'], ['montecarlo', 'Monte Carlo']] : [['fast', 'Fast'], ['montecarlo', 'Monte Carlo'], ['difference', 'Difference']]} onChange={setSource} />
          )}
        </div>
        {view === 'slices' ? (
          <>
            <PlaneView name="axial" {...planes} beams={beams} active={active} onActive={setActive} onTurn={(i, angle) => edit(i, { angle })} margin={margin} />
            <div className="planes"><PlaneView name="coronal" {...planes} /><PlaneView name="sagittal" {...planes} /></div>
          </>
        ) : (
          <Suspense fallback={<p className="loading">Loading 3D…</p>}>
            <BodyScene sex={sex} key={request.case} selected={goal} tumor={site} visible={visible} colors={colors} extras={extras} focus={[0, 0, patient.case.isocenter[2], 95]} />
          </Suspense>
        )}
        <div className="under key-row">
          {view === 'solid' ? <span className="hint">Red shell: everything that gets at least half the prescription. Green: beams.</span>
            : difference ? <span className="hint"><b className="key" style={{ borderColor: SERIES[0] }}>Fast engine too high</b> and <b className="key" style={{ borderColor: SERIES[1] }}>too low</b>, full color at 10% of the prescription.</span> : (
              <>
                <span className="colorbar"><span>Dose</span><b>0</b><i style={{ background: `linear-gradient(90deg, ${gradient('magma')})` }} /><b>{(1.1 * prescription).toFixed(0)} Gy</b></span>
                <span className="hint">Thick white line: 95% of the prescription. Thin: 50%.</span>
              </>
            )}
          <span className="value">{inAir ? 'Air, no dose shown' : `${structureName(probeOrgan)}: ${dose ? dose[probe].toFixed(1) : '–'} Gy`}</span>
        </div>
        <div className="transport">
          <button type="button" className="primary" disabled={!settled && !monteCarlo.running} onClick={() => { if (monteCarlo.running) stop(); else { start(); setSource('montecarlo'); } }}>{monteCarlo.running ? 'Stop' : 'Check with Monte Carlo'}</button>
          <progress max={1} value={monteCarlo.noise ? Math.min(1, (TARGET_NOISE / monteCarlo.noise) ** 2) : 0} aria-label="Monte Carlo progress" />
          <span className="status" role="status">
            {!settled ? 'Calculating…' : monteCarlo.batches || monteCarlo.running
              ? `${(monteCarlo.particles / 1e6).toFixed(1)} million particles, noise ${monteCarlo.noise ? `${monteCarlo.noise.toFixed(1)}%` : '–'}`
              : `Fast dose ready in ${(current!.milliseconds / 1000).toFixed(1)} s`}
          </span>
        </div>
      </div>
      <aside className="panel right" aria-label="Dose results">
        <Readouts items={[
          ['Target average', targetStats ? targetStats.mean.toFixed(1) : '–', 'Gy'],
          ['95% of target gets', targetStats ? targetStats.low.toFixed(1) : '–', 'Gy'],
          ['Outside target', body ? body[modality].bodyDose.toFixed(1) : '–', 'Gy·L'],
          ...(monteCarlo.assessment ? [
            ['Points that agree', monteCarlo.assessment.agreement.passing.toFixed(1), '%'],
            ['Typical difference', monteCarlo.assessment.agreement.difference.toFixed(1), '%'],
            ['Monte Carlo noise', monteCarlo.noise?.toFixed(1) ?? '–', '%'],
          ] as const : []),
        ]} />
        {monteCarlo.assessment && <p className="caption pad">Fast engine against Monte Carlo. A point agrees within 3% of the prescription or 3 mm.</p>}
        <section className="plot">
          <h2>Dose per organ</h2>
          <table className="data">
            <thead><tr><th>Gy</th><th>Average</th><th>Highest 2%</th><th>Average, {other(modality)}s</th></tr></thead>
            <tbody>{(structures ?? []).map((s, i) => (
              <tr key={s.id}><th scope="row"><i className="swatch" style={{ background: colors[s.id] }} />{structureName(s.id)}</th><td>{s.mean.toFixed(1)}</td><td>{s.high.toFixed(1)}</td><td>{rival?.[i].mean.toFixed(1)}</td></tr>
            ))}</tbody>
          </table>
        </section>
        <section className="plot grow">
          <header><h2>How much of each organ gets a dose</h2></header>
          <LineChart label="Dose-volume histogram" x={doseAxis} series={dvh} xLabel="Gy or more" yLabel="% of organ" yRange={[0, 102]} mark={prescription} unit="%" />
          <Check label={`Also show ${other(modality)}s, dashed`} checked={compare} onChange={setCompare} />
        </section>
        <section className="plot grow">
          <header><h2>Dose along beam 1</h2><div className="legend">{depth.map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>)}</div></header>
          {current && <LineChart label="Dose along the first beam, photons and protons" x={current.distance} series={depth} xLabel="cm past the target center" yLabel="% of target" unit="%" />}
          <p className="caption">Gaps are air, where no dose is shown.</p>
        </section>
      </aside>
    </div>
  );
}
