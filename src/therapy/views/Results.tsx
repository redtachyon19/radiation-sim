import { useMemo, useState } from 'react';
import { AIR } from '../../body/model/materials.ts';
import { OUTSIDE } from '../../body/model/anatomy.ts';
import { Check, Readouts, Segmented } from '../../shared/controls.tsx';
import { LineChart } from '../../shared/LineChart.tsx';
import { SERIES } from '../../shared/theme.ts';
import type { Modality, Vec3 } from '../model/beam.ts';
import type { Patient } from '../model/cases.ts';
import { DVH_POINTS, DVH_SPAN, graphDose, type StructureDose } from '../model/plan.ts';
import { structureName } from '../rendering/PlaneView.tsx';
import type { MonteCarloState, Treatment } from '../worker/client.ts';
import type { PlanSide } from '../worker/protocol.ts';

type Graph = 'organs' | 'depth' | 'across';
const GRAPHS: Record<Graph, { tab: string; title: string; caption: string }> = {
  organs: { tab: 'Organs', title: 'Dose across each organ', caption: 'The target should reach the dotted line, the rest drop early.' },
  depth: { tab: 'Depth', title: 'Dose along beam 1', caption: 'Gaps are air, where no dose is shown.' },
  across: { tab: 'Across', title: 'Dose along the dashed line', caption: 'Click a slice to move the line. Gaps are air, where no dose is shown.' },
};
const other = (m: Modality): Modality => (m === 'photon' ? 'proton' : 'photon');
const PLURAL: Record<Modality, string> = { photon: 'Photons', proton: 'Protons' };

export function Results({ patient, plan, modality, structures, monteCarlo, standard, position, colors }: {
  patient: Patient; plan: Treatment | null; modality: Modality; structures: StructureDose[] | undefined; monteCarlo: MonteCarloState;
  standard: Record<Modality, PlanSide> | null; position: Vec3; colors: Record<string, string>;
}) {
  const [graph, setGraph] = useState<Graph>('organs');
  const [compare, setCompare] = useState(false);
  const { prescription } = patient.case;
  const rival = plan?.sides[other(modality)].structures;

  const chart = useMemo(() => {
    if (!plan) return null;
    if (graph === 'organs') {
      return {
        x: Float64Array.from({ length: DVH_POINTS }, (_, i) => (i / (DVH_POINTS - 1)) * DVH_SPAN * graphDose(plan.request.total, prescription)), xLabel: 'Gy or more', yLabel: '% of organ', yRange: [0, 102] as [number, number], mark: prescription, unit: '%',
        series: [
          ...(structures ?? []).map((s) => ({ label: structureName(s.id), color: colors[s.id], values: s.volumeAbove })),
          ...(compare && rival ? rival.map((s) => ({ label: `${structureName(s.id)}, ${other(modality)}s`, color: colors[s.id], values: s.volumeAbove, dash: [5, 4] })) : []),
        ],
      };
    }
    if (graph === 'depth') {
      return {
        x: plan.distance, xLabel: 'cm past the target center', yLabel: '% of target', unit: '%',
        series: (['photon', 'proton'] as const).map((m, i) => ({ label: `${PLURAL[m]}${plan.request.beams[m][0] ? ` at ${plan.request.beams[m][0].angle}°` : ''}`, color: SERIES[i], values: plan.sides[m].along })),
      };
    }
    const { grid: g, organ, material } = patient.volume;
    const [j, k] = [1, 2].map((n) => Math.max(0, Math.min([g.ny, g.nz][n - 1] - 1, Math.floor((position[n] - [g.y0, g.z0][n - 1]) / g.d))));
    const start = g.nx * (j + g.ny * k);
    const along = (dose: Float32Array) => Float32Array.from({ length: g.nx }, (_, i) => (organ[start + i] === OUTSIDE || material[start + i] === AIR ? NaN : dose[start + i]));
    return {
      x: Float64Array.from({ length: g.nx }, (_, i) => g.x0 + (i + 0.5) * g.d), xLabel: 'cm across', yLabel: 'Gy', digits: 1, unit: ' Gy',
      series: [{ label: 'fast engine', color: SERIES[0], values: along(plan.dose) }, ...(monteCarlo.dose ? [{ label: 'Monte Carlo', color: SERIES[1], values: along(monteCarlo.dose) }] : [])],
    };
  }, [plan, graph, compare, structures, rival, prescription, patient, position, monteCarlo.dose, colors, modality]);

  const target = structures?.[0];
  const usual = standard?.[modality];
  const versus = (value: number | undefined, normal: number | undefined, unit: string): [string, string, string?] => {
    const [here, there] = [value, normal].map((v) => v?.toFixed(1));
    return [here ?? '–', unit, here && there && here !== there ? `normal ${there}` : undefined];
  };
  const { assessment } = monteCarlo;
  return (
    <aside className="panel results" aria-label="Dose results">
      <Readouts items={[
        ['Target average', ...versus(target?.mean, usual?.structures[0].mean, 'Gy')],
        ['95% of target gets', ...versus(target?.low, usual?.structures[0].low, 'Gy')],
        ['Outside target', ...versus(plan?.sides[modality].bodyDose, usual?.bodyDose, 'Gy·L')],
        ['Points that agree', assessment ? assessment.agreement.passing.toFixed(1) : '–', '%'],
        ['Typical difference', assessment ? assessment.agreement.difference.toFixed(1) : '–', '%'],
        ['Monte Carlo noise', monteCarlo.noise?.toFixed(1) ?? '–', '%'],
      ]} />
      <section className="plot grow">
        <Segmented<Graph> label="Graph" value={graph} options={(Object.keys(GRAPHS) as Graph[]).map((g) => [g, GRAPHS[g].tab] as const)} onChange={setGraph} />
        <header><h2>{GRAPHS[graph].title}</h2>
          {graph === 'organs' ? <Check label={`Also show ${other(modality)}s, dashed`} checked={compare} onChange={setCompare} />
            : chart && <div className="legend">{chart.series.map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>)}</div>}</header>
        {chart ? <LineChart key={graph} label={GRAPHS[graph].title} {...chart} /> : <div className="chart-box" />}
        <p className="caption">{GRAPHS[graph].caption}</p>
      </section>
      <section className="plot doses">
        <h2>Dose per organ</h2>
        <table className="data">
          <thead><tr><th>Gy</th><th>Average</th><th>Highest 2%</th><th>Average, {other(modality)}s</th></tr></thead>
          <tbody>{(structures ?? []).map((s, i) => (
            <tr key={s.id}><th scope="row"><i className="swatch" style={{ background: colors[s.id] }} />{structureName(s.id)}</th><td>{s.mean.toFixed(1)}</td><td>{s.high.toFixed(1)}</td><td>{rival?.[i].mean.toFixed(1)}</td></tr>
          ))}</tbody>
        </table>
      </section>
    </aside>
  );
}
