import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import { INK_2, LINE, LINE_2, PAGE, SANS, faded } from './theme.ts';

export const COMPACT = new Intl.NumberFormat('en', { notation: 'compact' });

export interface Series { label: string; color: string; values: ArrayLike<number>; dash?: number[] }

export function LineChart(p: {
  label: string; x: ArrayLike<number>; series: Series[]; xLabel: string; yLabel: string;
  yRange?: [number, number]; /** Equal steps are equal factors. */ log?: boolean; /** Shades this part of the x axis. */ band?: readonly [number, number]; mark?: number | null; digits?: number; unit?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const latest = useRef(p);
  latest.current = p;
  const structure = JSON.stringify([p.series.map((s) => [s.label, s.color, s.dash]), p.xLabel, p.yLabel, p.yRange, p.log]);
  const data = () => [Array.from(latest.current.x), ...latest.current.series.map((s) => Array.from(s.values, (v) => (Number.isFinite(v) ? v : null)))] as uPlot.AlignedData;

  useEffect(() => {
    const el = host.current!;
    const axis = (label: string, size: number, space: number): uPlot.Axis => ({
      stroke: INK_2, font: `11px ${SANS}`, labelFont: `11px ${SANS}`, label, labelSize: 16, labelGap: 0,
      size, gap: 4, space, grid: { stroke: LINE, width: 1 }, ticks: { stroke: LINE_2, width: 1, size: 4 },
    });
    const u = new uPlot({
      width: Math.max(50, el.clientWidth), height: Math.max(50, el.clientHeight), padding: [8, 14, 0, 0], legend: { show: false },
      cursor: { drag: { x: false, y: false }, y: false, points: { size: 8, width: 2, stroke: () => PAGE, fill: (_u: uPlot, i: number) => latest.current.series[i - 1].color } },
      scales: { x: { time: false }, y: { ...(p.yRange && { range: p.yRange }), ...(p.log && { distr: 3 as const }) } },
      axes: [axis(p.xLabel, 24, 50), { ...axis(p.yLabel, 44, 26), ...(p.log && { values: (_u: uPlot, at: number[]) => at.map((v) => (v == null ? '' : COMPACT.format(v))) }) }],
      series: [{}, ...p.series.map((s) => ({ label: s.label, stroke: s.color, width: 2, dash: s.dash, points: { show: false } }))],
      hooks: {
        drawClear: [(c) => {
          const { band } = latest.current;
          if (!band) return;
          const { left, top, width, height } = c.bbox;
          const [a, b] = band.map((v) => Math.max(left, Math.min(left + width, c.valToPos(v, 'x', true))));
          c.ctx.fillStyle = faded(0.16);
          c.ctx.fillRect(a, top, b - a, height);
        }],
        draw: [(c) => {
          const at = latest.current.mark;
          if (at == null) return;
          const x = c.valToPos(at, 'x', true);
          c.ctx.save();
          c.ctx.strokeStyle = INK_2;
          c.ctx.setLineDash([4, 4]);
          c.ctx.beginPath(); c.ctx.moveTo(x, c.bbox.top); c.ctx.lineTo(x, c.bbox.top + c.bbox.height); c.ctx.stroke();
          c.ctx.restore();
        }],
        setCursor: [(c) => {
          const box = tip.current;
          if (!box) return;
          const i = c.cursor.idx;
          if (i == null || c.cursor.left == null || c.cursor.left < 0) { box.hidden = true; return; }
          const { series, digits = 0, xLabel, unit = '' } = latest.current;
          box.hidden = false;
          box.replaceChildren(...[`${xLabel}: ${+c.data[0][i].toFixed(1)}`, ...series.map((s) => `${s.label}: ${Number.isFinite(s.values[i]) ? `${s.values[i].toFixed(digits)}${unit}` : '–'}`)].map((text, k) => {
            const row = document.createElement('div');
            if (k) { const dot = document.createElement('i'); dot.style.background = series[k - 1].color; row.append(dot); }
            row.append(text);
            return row;
          }));
          const right = c.cursor.left > c.over.clientWidth / 2;
          box.style.left = right ? '48px' : 'auto';
          box.style.right = right ? 'auto' : '16px';
        }],
      },
    }, data(), el);
    plot.current = u;
    const observer = new ResizeObserver(() => u.setSize({ width: Math.max(50, el.clientWidth), height: Math.max(50, el.clientHeight) }));
    observer.observe(el);
    return () => { observer.disconnect(); u.destroy(); plot.current = null; };
  }, [structure]);

  useEffect(() => { plot.current?.setData(data()); }, [p.x, p.series, p.mark, p.band]);
  return (
    <div className="chart-box">
      <div className="chart" ref={host} role="img" aria-label={p.label} />
      <div className="tip" ref={tip} hidden />
    </div>
  );
}
