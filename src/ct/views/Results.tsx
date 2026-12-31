import { useMemo, useState } from 'react';
import type { MaterialName } from '../../body/model/materials.ts';
import { Canvas, bitmap } from '../../shared/Canvas.tsx';
import { Readouts, Segmented } from '../../shared/controls.tsx';
import { COMPACT, LineChart } from '../../shared/LineChart.tsx';
import { SERIES } from '../../shared/theme.ts';
import { detectorOffset } from '../model/scanner.ts';
import type { Contrast, ScanSettings } from '../model/settings.ts';
import type { NormalMessage, ScanMessage } from '../worker/worker.ts';

type Graph = 'line' | 'brightness' | 'tissues' | 'energies' | 'detector';
const GRAPHS: Record<Graph, { tab: string; title: string }> = {
  line: { tab: 'Line', title: 'Along the dashed line' },
  brightness: { tab: 'Brightness', title: 'How much of the image has each CT number' },
  tissues: { tab: 'Tissues', title: 'Average CT number of each tissue, HU' },
  energies: { tab: 'Energies', title: 'X-ray energies, before and after the body' },
  detector: { tab: 'Detector', title: 'X-rays counted at one angle' },
};
/** Air is left out, or it would dwarf everything else. */
const BINS = { from: -950, to: 1600, width: 10 };
const TISSUE_NAMES: Partial<Record<MaterialName, string>> = { soft: 'other soft tissue', spongiosa: 'spongy bone' };

const count = (n: number) => (n < 10 ? n.toFixed(1) : Math.round(n).toLocaleString('en'));

export function Results({ scan, normal, settings, contrast, row }: { scan: ScanMessage | null; normal: NormalMessage['normal'] | null; settings: ScanSettings; contrast: Contrast; row: number }) {
  const [graph, setGraph] = useState<Graph>('line');
  const result = scan?.result ?? null;

  const sinogram = useMemo(() => {
    if (!scan) return null;
    const n = scan.geometry.detectors;
    const views = scan.sinogram.length / n;
    let top = 0.1;
    for (const v of scan.sinogram) top = Math.max(top, v);
    return bitmap(Math.max(1, views), n, (data) => {
      for (let v = 0; v < views; v++) for (let d = 0; d < n; d++) {
        const p = (d * views + v) * 4;
        data.fill(255 * Math.max(0, scan.sinogram[v * n + d] / top), p, p + 3);
        data[p + 3] = 255;
      }
    });
  }, [scan]);

  const chart = useMemo(() => {
    if (!scan) return null;
    const { size, hounsfield, geometry } = scan;
    if (graph === 'line') {
      const field = geometry.fieldOfView;
      const j = Math.max(0, Math.min(size - 1, Math.floor(((row + field / 2) / field) * size)));
      const along = (image: Float32Array) => image.slice(j * size, (j + 1) * size);
      return {
        x: Float64Array.from({ length: size }, (_, i) => ((i + 0.5) / size - 0.5) * field), xLabel: 'cm across', yLabel: 'HU', yRange: [-1100, 1600] as [number, number], unit: ' HU',
        series: [...(result ? [{ label: 'true body', color: SERIES[1], values: along(result.truth.hounsfield) }] : []), { label: 'scan', color: SERIES[0], values: along(hounsfield) }],
      };
    }
    if (graph === 'brightness') {
      const share = new Float64Array((BINS.to - BINS.from) / BINS.width);
      for (const h of hounsfield) { const b = Math.floor((h - BINS.from) / BINS.width); if (b >= 0 && b < share.length) share[b] += 100 / hounsfield.length; }
      return {
        x: Float64Array.from(share, (_, i) => BINS.from + (i + 0.5) * BINS.width), xLabel: 'CT number, HU', yLabel: '% of image', digits: 2, unit: '%',
        series: [{ label: 'scan', color: SERIES[0], values: share }], band: [contrast.center - contrast.width / 2, contrast.center + contrast.width / 2] as const,
      };
    }
    if (graph === 'energies' && result) {
      const { kev, before, after } = result.beam;
      return {
        x: kev, xLabel: 'keV', yLabel: '% of photons', digits: 1, unit: '%',
        series: [{ label: 'before', color: SERIES[1], values: before.map((v) => 100 * v) }, { label: 'after', color: SERIES[0], values: after.map((v) => 100 * v) }],
      };
    }
    if (graph === 'detector') {
      return {
        x: Float64Array.from(scan.counts, (_, i) => detectorOffset(i, geometry)), xLabel: 'cm along the detector', yLabel: 'photons', log: true,
        series: [{ label: 'photons', color: SERIES[0], values: scan.counts }],
      };
    }
    return null;
  }, [scan, graph, row, contrast]);

  const captions: Record<Graph, string> = {
    line: 'Water is 0 and air is −1000. Click the image to move the line.',
    brightness: `The shaded part is what ${contrast.name} contrast spreads from black to white. Air is left out.`,
    tissues: 'Edges are left out, because a pixel there mixes two tissues.',
    energies: result ? `Weak X-rays are absorbed first, so the average rises from ${result.meanKev.toFixed(0)} to ${result.beam.meanAfter.toFixed(0)} keV.` : 'Appears when the scan is complete.',
    detector: 'The dip is the shadow of the body. Each number on the scale is ten times the one below.',
  };
  /** A value of this scan, and the same value of a normal scan if that differs. */
  const versus = (unit: string, of: (r: Pick<NormalMessage['normal'], 'quality' | 'grain' | 'fewestPhotons' | 'meanKev'>) => string): [string, string, string?] => {
    const [here, there] = [result ? of(result) : '–', result && normal ? of(normal) : null];
    return [here, unit, there === null || there === here ? undefined : `normal ${there}`];
  };
  const measured = result && result.view * result.geometry.detectors;
  const dose = result && normal ? (100 * result.absorbed * result.meanKev) / (normal.absorbed * normal.meanKev) : null;

  return (
    <aside className="panel results" aria-label="Results">
      <Readouts items={[
        ['Soft tissue error', ...versus('HU', (r) => r.quality.softError.toFixed(0))],
        ['Grain', ...versus('HU', (r) => r.grain?.toFixed(0) ?? '–')],
        ['Dose to this slice', dose === null ? '–' : `${dose < 10 ? +dose.toFixed(1) : dose.toFixed(0)}%`, 'of normal'],
        ['Darkest ray', ...versus('photons', (r) => count(r.fewestPhotons))],
        ['Mean energy', ...versus('keV', (r) => r.meanKev.toFixed(0))],
        ['Measurements', measured === null ? '–' : COMPACT.format(measured), '', measured !== null && normal && normal.measurements !== measured ? `normal ${COMPACT.format(normal.measurements)}` : undefined],
      ]} />
      <section className="plot grow">
        <Segmented<Graph> label="Graph" value={graph} options={(Object.keys(GRAPHS) as Graph[]).map((g) => [g, GRAPHS[g].tab] as const)} onChange={setGraph} />
        <header><h2>{GRAPHS[graph].title}</h2>
          {chart && chart.series.length > 1 && <div className="legend">{chart.series.map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>)}</div>}</header>
        {graph === 'tissues' ? (
          <div className="tissues">
            <table className="data">
              <thead><tr><th>Tissue</th><th>True</th><th>Scan</th><th>Difference</th></tr></thead>
              <tbody>{result?.tissues.map((t) => {
                const off = Math.round(t.measured) - Math.round(t.truth);
                return <tr key={t.name}><th>{TISSUE_NAMES[t.name] ?? t.name}</th>{[t.truth, t.measured].map((v, i) => <td key={i}>{Math.round(v).toLocaleString('en')}</td>)}<td>{off > 0 ? '+' : ''}{off}</td></tr>;
              })}</tbody>
            </table>
          </div>
        ) : chart ? <LineChart key={graph} label={GRAPHS[graph].title} {...chart} /> : <div className="chart-box" />}
        <p className="caption">{captions[graph]}</p>
      </section>
      <section className="plot raw">
        <h2>What the scanner measures</h2>
        <Canvas label="Raw measurements, one column per angle" paint={(ctx, w, h) => {
          if (!sinogram || !scan) return;
          const done = scan.phase === 'scanning' ? scan.view / settings.views : 1;
          ctx.drawImage(sinogram, 0, 0, w * done, h);
        }} />
        <p className="hint">Each column is one angle and brighter means more X-rays were stopped. The image is computed from this and nothing else.</p>
      </section>
    </aside>
  );
}
