import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { CardLook, Zone } from '../../body/BodyCard.tsx';
import { AIR } from '../../body/model/materials.ts';
import type { OrganId } from '../../body/model/organs.ts';
import type { PelvisState } from '../../body/model/presets.ts';
import { surface } from '../../body/model/mesh.ts';
import { titaniumSkeleton, type Anatomy, type Sex } from '../../body/model/anatomy.ts';
import type { Extra } from '../../body/rendering/BodyScene.tsx';
import { Segmented } from '../../shared/controls.tsx';
import { Scale } from '../../shared/Scale.tsx';
import { ACCENT, INK, PAGE, SECOND, SERIES } from '../../shared/theme.ts';
import type { Beam, Modality, Vec3 } from '../model/beam.ts';
import { CASES, buildPatient, caseById, organAt, tumorSite, type CaseId, type Patient } from '../model/cases.ts';
import { planFor, standardPlan, type PlanChoice } from '../model/presets.ts';
import { differenceColor, doseColor } from '../rendering/overlay.ts';
import { PlaneView, structureName } from '../rendering/PlaneView.tsx';
import { TARGET_NOISE, useTreatment } from '../worker/client.ts';
import type { PlanSide } from '../worker/protocol.ts';
import { Controls } from './Controls.tsx';
import { Results } from './Results.tsx';

const BodyScene = lazy(() => import('../../body/rendering/BodyScene.tsx').then((m) => ({ default: m.BodyScene })));

type Source = 'fast' | 'montecarlo' | 'difference';
/** The planned region is made of cells, and the slice has to lie inside the outer ones. */
const EDGE = 0.2;

/** The surfaces around the dose in 3D, from the outside in: the share of the prescription each one holds at least. */
const SHELLS = [{ name: 'Outer shell', share: 0.2, opacity: 0.5 }, { name: 'Middle shell', share: 0.5, opacity: 0.75 }, { name: 'Inner shell', share: 0.95, opacity: 0.95 }];

/** The case whose target is nearest to a height, if its region reaches that far. */
const caseAt = (sex: Sex, z: number) => CASES[sex].filter((c) => c.id !== 'water' && Math.abs(c.isocenter[2] - z) < c.halfHeight - EDGE)
  .sort((a, b) => Math.abs(a.isocenter[2] - z) - Math.abs(b.isocenter[2] - z))[0];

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
    return { id: `beam-${i}`, surface: { positions, indices }, color: INK, opacity: 0.12 };
  });
}

type PlannerProps = {
  sex: Sex; pelvis: PelvisState; anatomy: Anatomy | null; failed: boolean; z: number; onZ: (z: number) => void; look: CardLook; onLook: (look: CardLook) => void;
  /** Where he is between his two states, or null for her. */ preset: number | null;
  /** Tells the body card which part is treated, and whether the water tank takes its place. */
  onPlace: (zone: Zone | null, tank: boolean) => void;
};

/** The treatment planner. The body it treats is beside it, and its line sets the height of the slice. */
export function Planner(props: PlannerProps) {
  // While the man changes state his new body loads. The old one stays until then, so the plan is not lost.
  const last = useRef<Anatomy | null>(null);
  if (props.anatomy) last.current = props.anatomy;
  if (!last.current) return <div className="stage"><p className="loading">{props.failed ? 'The body could not be loaded. Reload the page to try again.' : 'Loading the body…'}</p></div>;
  return <Workspace {...props} anatomy={last.current} />;
}

function Workspace({ sex, pelvis, anatomy: bones, z, onZ, look, onLook, onPlace, preset }: PlannerProps & { anatomy: Anatomy }) {
  const { titanium } = look;
  const anatomy = useMemo(() => (titanium ? titaniumSkeleton(bones) : bones), [bones, titanium]);
  const [id, setId] = useState<CaseId>(() => (caseAt(sex, z) ?? CASES[sex][0]).id);
  const chosen = caseById(sex, id);
  const [choice, setChoice] = useState<PlanChoice>(() => standardPlan(chosen));
  const [setup, setSetup] = useState<string | null>('standard');
  const [modality, setModality] = useState<Modality>('photon');
  const [view, setView] = useState<'slices' | 'solid'>('slices');
  const [source, setSource] = useState<Source>('fast');
  const [active, setActive] = useState<number | null>(null);
  // The height is shared with the body card, except in the tank.
  const [point, setPoint] = useState<Vec3>(chosen.isocenter);
  const tank = id === 'water';
  const [low, high] = [chosen.isocenter[2] - chosen.halfHeight + EDGE, chosen.isocenter[2] + chosen.halfHeight - EDGE];
  const height = tank ? point[2] : Math.max(low, Math.min(high, z));
  const position = useMemo((): Vec3 => [point[0], point[1], height], [point, height]);
  const setPosition = (p: Vec3) => { setPoint(p); if (!tank) onZ(p[2]); };
  // Opened at a height no case reaches: go to the first case.
  useEffect(() => { if (!tank && (z < low || z > high)) onZ(chosen.isocenter[2]); }, []);
  useEffect(() => { onPlace(tank ? null : { low, high, target: [chosen.isocenter[0], chosen.isocenter[2]] }, tank); }, [id]);
  const pickCase = (next: CaseId) => {
    const c = caseById(sex, next);
    setId(next); setChoice(standardPlan(c)); setSetup('standard'); setPoint(c.isocenter); setSource('fast');
    if (next === 'water') setView('slices'); else onZ(+c.isocenter[2].toFixed(1));
  };

  const request = useMemo(() => ({ sex, case: id, pelvis, titanium: titanium && !tank, modality, ...choice }), [sex, id, pelvis, titanium, tank, modality, choice]);
  const { plan, monteCarlo, start, stop } = useTreatment(request);

  const patient = useMemo(() => buildPatient(anatomy, id), [anatomy, id]);
  const site = tumorSite(id);
  const detailed = useMemo(() => (tank ? null : { anatomy, tumor: site }), [anatomy, tank, site]);
  const colors = useMemo(() => Object.fromEntries(patient.structures.map((s, i) => [s.id, SERIES[i]])), [patient]);
  const beams = choice.beams[modality];
  const margin = choice.margins[modality];
  const { prescription } = patient.case;
  const current = plan?.request.case === id ? plan : null;
  const settled = current?.request === request;

  const change = (c: Partial<PlanChoice>) => { setChoice((old) => ({ ...old, ...c })); setSetup(null); };
  const turn = (i: number, angle: number) => change({ beams: { ...choice.beams, [modality]: beams.map((b, k) => (k === i ? { ...b, angle } : b)) } });

  // The standard plan with real bones is what every other plan is compared with. It is the first one made for each case.
  const [standards, setStandards] = useState<Record<string, Record<Modality, PlanSide>>>({});
  const kind = [id, pelvis].join();
  useEffect(() => {
    if (!plan || plan.request.titanium) return;
    const { case: made, pelvis: state, beams: b, margins: m } = plan.request;
    if (JSON.stringify({ beams: b, margins: m }) === JSON.stringify(standardPlan(caseById(sex, made)))) setStandards((old) => ({ ...old, [[made, state].join()]: plan.sides }));
  }, [plan]);

  const shownSource: Source = monteCarlo.dose && settled ? source : 'fast';
  const dose = current ? (shownSource === 'montecarlo' ? monteCarlo.dose : current.dose) : null;
  const difference = useMemo(() => (shownSource === 'difference' && monteCarlo.dose && current
    ? monteCarlo.dose.map((v, i) => current.dose[i] - v) : null), [shownSource, monteCarlo.dose, current]);
  const structures = shownSource === 'montecarlo' && monteCarlo.assessment ? monteCarlo.assessment.structures : current?.sides[modality].structures;

  const goal = useMemo(() => ({ organ: patient.case.target, title: '' }), [patient]);
  const visible = useMemo(() => new Set<OrganId>(['skin', patient.case.target, ...patient.case.watch, 'spine', 'skull']), [patient]);
  const extras = useMemo((): Extra[] => {
    if (view !== 'solid' || !dose) return [];
    const { grid: g } = patient.volume;
    return [
      ...beamSurfaces(patient, beams, margin),
      ...SHELLS.map(({ name, share, opacity }) => ({
        id: name, color: doseColor(share)!, opacity, plain: true,
        surface: surface(dose.map((v, i) => (patient.volume.organ[i] === 255 ? 1 : share - v / prescription)), [g.nx, g.ny, g.nz], g.d, [g.x0 + g.d / 2, g.y0 + g.d / 2, g.z0 + g.d / 2]),
      })),
    ];
  }, [view, dose, patient, prescription, beams, margin]);

  const probe = useMemo(() => {
    const g = patient.volume.grid;
    const [i, j, k] = [0, 1, 2].map((n) => Math.floor((position[n] - [g.x0, g.y0, g.z0][n]) / g.d));
    return Math.min(g.nz - 1, k) * g.nx * g.ny + Math.min(g.ny - 1, j) * g.nx + Math.min(g.nx - 1, i);
  }, [patient, position]);
  const probeOrgan = organAt(patient.volume, probe);
  const inAir = !probeOrgan || patient.volume.material[probe] === AIR;

  const planes = { patient, source: detailed, position, onMove: setPosition, dose, difference, colors };
  return (
    <div className="stage">
      <div className="toolbar">
        <Segmented<'slices' | 'solid'> named label="View" value={view} options={tank ? [['slices', 'Slices']] : [['slices', 'Slices'], ['solid', '3D']]} onChange={setView} />
        {monteCarlo.dose && settled && (
          <Segmented<Source> named label="Dose engine" value={shownSource} options={view === 'solid' ? [['fast', 'Fast'], ['montecarlo', 'Monte Carlo']] : [['fast', 'Fast'], ['montecarlo', 'Monte Carlo'], ['difference', 'Difference']]} onChange={setSource} />
        )}
        {view === 'solid' ? <p className="hint">Each shell has the color of its dose on the scale. The pale shapes are the beams.</p>
          : difference ? <p className="hint"><b className="key" style={{ borderColor: SECOND }}>Fast engine too high</b> and <b className="key" style={{ borderColor: ACCENT }}>too low</b>, full color at 10% of the prescription.</p>
          : <p className="hint">Thick white line: 95% of the prescription. Thin: 50%.</p>}
      </div>
      <div className="views">
        {view === 'slices' ? (
          <PlaneView name="axial" {...planes} beams={beams} active={active} onActive={setActive} onTurn={turn} margin={margin} />
        ) : (
          <Suspense fallback={<p className="loading">Loading 3D…</p>}>
            <BodyScene sex={sex} key={id} selected={goal} tumor={site} boneFinish={titanium ? 'titanium' : 'bone'} preset={preset} visible={visible} colors={colors} extras={extras} focus={[0, 0, chosen.isocenter[2], 95]} />
          </Suspense>
        )}
        <div className="probe">{inAir ? 'Air, no dose shown' : `${structureName(probeOrgan)}: ${dose ? dose[probe].toFixed(1) : '–'} Gy`}</div>
      </div>
      {difference ? (
        <Scale title="Difference, Gy" from={-0.1 * prescription} to={0.1 * prescription} color={(v) => differenceColor(v / (0.1 * prescription))} at={inAir ? null : difference[probe]}
          marks={[{ name: 'Too high', value: 0.1 * prescription }, { name: 'Agrees', value: 0 }, { name: 'Too low', value: -0.1 * prescription }]} />
      ) : (
        <Scale title="Dose, Gy" from={0} to={1.1 * prescription} color={(v) => doseColor(v / prescription) ?? PAGE} at={inAir ? null : dose?.[probe]}
          marks={[{ name: 'Prescribed', value: prescription }, ...(view === 'solid' ? SHELLS : [{ name: 'Thick line', share: 0.95 }, { name: 'Thin line', share: 0.5 }]).map(({ name, share }) => ({ name, value: share * prescription })), { name: 'None', value: 0 }]} />
      )}
      <Results patient={patient} plan={current} modality={modality} structures={structures} monteCarlo={monteCarlo} standard={standards[kind] ?? null} position={position} colors={colors} />
      <div className="controls">
        <div className="transport">
          <button type="button" className="primary" disabled={!settled && !monteCarlo.running} onClick={() => { if (monteCarlo.running) stop(); else { start(); setSource('montecarlo'); } }}>{monteCarlo.running ? 'Stop' : 'Check with Monte Carlo'}</button>
          <span className="status" role="status">
            {!settled ? 'Calculating…' : monteCarlo.batches || monteCarlo.running
              ? `${(monteCarlo.particles / 1e6).toFixed(1)} million particles, noise ${monteCarlo.noise ? `${monteCarlo.noise.toFixed(1)}%` : '–'}`
              : `Fast dose ready in ${(current!.milliseconds / 1000).toFixed(1)} s`}
          </span>
          {monteCarlo.running && <progress max={1} value={monteCarlo.noise ? Math.min(1, (TARGET_NOISE / monteCarlo.noise) ** 2) : 0} aria-label="Monte Carlo progress" />}
          {monteCarlo.assessment && <p className="hint">Fast engine against Monte Carlo. A point agrees within 3% of the prescription or 3 mm.</p>}
        </div>
        <section className="planes" aria-label="The same spot from the front and from the side"><PlaneView name="coronal" {...planes} /><PlaneView name="sagittal" {...planes} /></section>
        <Controls sex={sex} id={id} onCase={pickCase} preset={setup} onPreset={(e) => { setChoice(planFor(chosen, e)); setSetup(e); }}
          titanium={titanium} onTitanium={(on) => onLook({ ...look, titanium: on })} modality={modality} onModality={(m) => { setModality(m); setSource('fast'); }}
          plan={choice} standard={standardPlan(chosen)} onChange={change} />
      </div>
    </div>
  );
}
