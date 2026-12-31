import { Canvas } from './Canvas.tsx';
import { ACCENT, INK, INK_2, LINE_2, SANS } from './theme.ts';

export interface Mark { name: string; value: number; /** Said instead of the value. */ text?: string }

const [LEFT, BAR, TEXT, ROW, EDGE] = [10, 20, 44, 15, 8];

/** Where each name goes: beside its value, or as near as the names around it allow. */
export function spread(wanted: number[], gap: number, low: number, high: number): number[] {
  const at = [...wanted];
  for (let i = 0; i < at.length; i++) at[i] = Math.max(at[i], i ? at[i - 1] + gap : low);
  for (let i = at.length - 1; i >= 0; i--) at[i] = Math.min(at[i], i < at.length - 1 ? at[i + 1] - gap : high);
  return at;
}

/** What each shade beside it stands for. `box` marks the part a setting picks out, and `at` the value being pointed at. */
export function Scale({ title, note, from, to, color, marks, box, at }: {
  title: string; note?: string; from: number; to: number; color: (value: number) => string; marks: Mark[]; box?: readonly [number, number]; at?: number | null;
}) {
  const said = (m: Mark) => m.text ?? m.value.toLocaleString('en', { maximumFractionDigits: Math.abs(m.value) < 10 ? 1 : 0 }).replace('-', '−');
  const sorted = [...marks].sort((a, b) => b.value - a.value);
  const within = (v: number) => Math.max(from, Math.min(to, v));
  return (
    <div className="scale">
      <h2>{title}</h2>
      <Canvas label={`${title}: ${sorted.map((m) => `${m.name} ${said(m)}`).join(', ')}`} paint={(ctx, w, h) => {
        const Y = (v: number) => EDGE + ((to - within(v)) / (to - from)) * (h - 2 * EDGE);
        for (let y = EDGE; y < h - EDGE; y++) {
          ctx.fillStyle = color(to - ((y + 0.5 - EDGE) / (h - 2 * EDGE)) * (to - from));
          ctx.fillRect(LEFT, y, BAR, 1.5);
        }
        ctx.lineWidth = 1;
        ctx.strokeStyle = LINE_2;
        ctx.strokeRect(LEFT - 0.5, EDGE - 0.5, BAR + 1, h - 2 * EDGE + 1);
        ctx.font = `12px ${SANS}`;
        ctx.textBaseline = 'middle';
        const rows = spread(sorted.map((m) => Y(m.value)), ROW, EDGE, h - EDGE);
        sorted.forEach((m, i) => {
          ctx.strokeStyle = INK_2;
          ctx.beginPath(); ctx.moveTo(LEFT + BAR + 1, Y(m.value)); ctx.lineTo(TEXT - 3, rows[i]); ctx.stroke();
          ctx.fillStyle = INK;
          ctx.fillText(m.name, TEXT, rows[i]);
          ctx.fillStyle = INK_2;
          ctx.fillText(said(m), TEXT + ctx.measureText(`${m.name} `).width, rows[i], w - TEXT - ctx.measureText(`${m.name} `).width);
        });
        if (box) {
          ctx.strokeStyle = ACCENT;
          ctx.lineWidth = 2;
          ctx.strokeRect(LEFT - 3, Y(box[1]), BAR + 6, Y(box[0]) - Y(box[1]));
        }
        if (at != null && Number.isFinite(at)) {
          ctx.fillStyle = INK;
          ctx.beginPath(); ctx.moveTo(LEFT - 1, Y(at)); ctx.lineTo(0, Y(at) - 5); ctx.lineTo(0, Y(at) + 5); ctx.fill();
        }
      }} />
      {note && <p className="hint">{note}</p>}
    </div>
  );
}
