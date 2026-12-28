import { AIR } from '../../body/model/materials.ts';
import { useMemo, type PointerEvent } from 'react';
import type { Shape } from '../../body/model/shapes.ts';
import { ORGANS, organIndex } from '../../body/model/organs.ts';
import { OUTSIDE } from '../../body/model/voxels.ts';
import { Canvas, fit } from '../../shared/Canvas.tsx';
import { PLANE_AXES, anatomyImage, cutPlane, type PlaneName } from '../../shared/planes.ts';
import { ACCENT, INK, INK_2, PAGE, SANS } from '../../shared/theme.ts';
import type { Beam, Vec3 } from '../model/beam.ts';
import type { Patient } from '../model/cases.ts';
import { contourPath, differenceWash, doseWash, sampleDose } from './overlay.ts';

const TITLES: Record<PlaneName, string> = { axial: 'From the feet', coronal: 'From the front', sagittal: 'From the side' };
const RING = 25.5;

export function PlaneView({ name, patient, shapes, position, onMove, dose, difference, colors, beams, active, onActive, onTurn, margin }: {
  name: PlaneName; patient: Patient; shapes: Shape[] | null; position: Vec3; onMove: (p: Vec3) => void;
  dose: Float32Array | null; difference: Float32Array | null; colors: Record<string, string>;
  beams?: Beam[]; active?: number | null; onActive?: (i: number | null) => void; onTurn?: (i: number, angle: number) => void; margin?: number;
}) {
  const [a, b, c] = PLANE_AXES[name];
  const at = position[c];
  const { volume } = patient;
  const plane = useMemo(() => cutPlane(shapes ?? volume, volume.grid, name, at), [shapes, volume, name, at]);
  const anatomy = useMemo(() => anatomyImage(plane), [plane]);
  const outlines = useMemo(() => patient.structures.map(({ id }) => {
    const index = organIndex(id);
    return { id, path: contourPath(plane.width, plane.height, (i) => (plane.organ[i] === index ? 1 : 0), 0.5) };
  }), [plane, patient]);
  const { prescription } = patient.case;
  const inside = (i: number) => plane.organ[i] !== OUTSIDE && plane.material[i] !== AIR;
  const wash = useMemo(() => {
    if (difference) return { image: differenceWash(plane, sampleDose(volume, difference, plane, at), 0.1 * prescription, inside), lines: [] };
    if (!dose) return null;
    const s = sampleDose(volume, dose, plane, at);
    const value = (i: number) => (inside(i) ? s[i] : 0);
    return { image: doseWash(plane, s, prescription, inside), lines: [0.95, 0.5].map((f) => contourPath(plane.width, plane.height, value, f * prescription)) };
  }, [plane, dose, difference, volume, at, prescription]);

  const extent = beams ? 2 * RING + 4 : 0;
  const [w0, h0] = [plane.width * plane.d, plane.height * plane.d];
  const mid = patient.case.isocenter;
  const place = (w: number, h: number) => {
    if (!beams) { const f = fit(w, h, w0, h0, 4); return { s: f.scale, X: (x: number) => f.x + (x - plane.left) * f.scale, Y: (y: number) => f.y + (b === 2 ? plane.top - y : y - plane.top) * f.scale }; }
    const s = Math.min(w / extent, h / (extent * 0.78));
    return { s, X: (x: number) => w / 2 + x * s, Y: (y: number) => h / 2 + y * s };
  };
  const ring = (w: number, h: number) => ({ rx: Math.min(RING * place(w, h).s, w / 2 - 18), ry: Math.min(RING * place(w, h).s, h / 2 - 18) });
  const handle = (angle: number, w: number, h: number) => {
    const t = (angle * Math.PI) / 180;
    const { rx, ry } = ring(w, h);
    const p = place(w, h);
    const [ix, iy] = [p.X(mid[0]), p.Y(mid[1])];
    const [dx, dy] = [Math.sin(t), -Math.cos(t)];
    const [cx, cy] = [(ix - w / 2) / rx, (iy - h / 2) / ry];
    const [ex, ey] = [dx / rx, dy / ry];
    const A = ex * ex + ey * ey;
    const B = cx * ex + cy * ey;
    const k = (-B + Math.sqrt(Math.max(0, B * B - A * (cx * cx + cy * cy - 1)))) / A;
    return { x: ix + k * dx, y: iy + k * dy, ix, iy };
  };
  const drag = (x: number, y: number, w: number, h: number) => {
    const p = place(w, h);
    if (active != null && onTurn) {
      const t = Math.atan2(x - p.X(mid[0]), -(y - p.Y(mid[1])));
      onTurn(active, ((Math.round((t * 180) / Math.PI / 5) * 5) + 360) % 360);
      return;
    }
    const g = volume.grid;
    const low = [g.x0, g.y0, g.z0];
    const size = [g.nx, g.ny, g.nz];
    const next = [...position] as Vec3;
    next[a] = plane.left + (x - p.X(plane.left)) / p.s;
    next[b] = b === 2 ? plane.top - (y - p.Y(plane.top)) / p.s : plane.top + (y - p.Y(plane.top)) / p.s;
    for (const i of [a, b]) next[i] = +Math.max(low[i] + 0.2, Math.min(low[i] + size[i] * g.d - 0.2, next[i])).toFixed(1);
    onMove(next);
  };
  return (
    <Canvas className={beams ? 'main' : ''} label={`${name} slice with dose`} cursor="crosshair"
      onDown={(x, y, w, h, e: PointerEvent) => {
        (e.target as Element).setPointerCapture(e.pointerId);
        const i = beams?.findIndex((q) => { const p = handle(q.angle, w, h); return Math.hypot(p.x - x, p.y - y) < 18; }) ?? -1;
        if (i >= 0) onActive?.(i); else drag(x, y, w, h);
      }}
      onMove={(x, y, w, h, e) => { if (e.buttons) drag(x, y, w, h); }}
      onUp={() => onActive?.(null)}
      paint={(ctx, w, h) => {
        const { s, X, Y } = place(w, h);
        const [left, top] = [X(plane.left), Y(plane.top)];
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(anatomy, left, top, w0 * s, h0 * s);
        if (wash) ctx.drawImage(wash.image, left, top, w0 * s, h0 * s);
        ctx.save();
        ctx.translate(left, top);
        ctx.scale(s * plane.d, s * plane.d);
        const thin = 1 / (s * plane.d);
        for (const { id, path } of [...outlines].reverse()) { ctx.strokeStyle = colors[id]; ctx.lineWidth = (id === patient.case.target ? 2.2 : 1.5) * thin; ctx.stroke(path); }
        ctx.strokeStyle = INK;
        wash?.lines.forEach((path, i) => { ctx.globalAlpha = i ? 0.75 : 1; ctx.lineWidth = (i ? 0.8 : 2.2) * thin; ctx.stroke(path); });
        ctx.restore();
        if (!beams) {
          ctx.strokeStyle = 'rgba(83,221,189,.55)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(X(position[a]), top); ctx.lineTo(X(position[a]), top + h0 * s);
          ctx.moveTo(left, Y(position[b])); ctx.lineTo(left + w0 * s, Y(position[b])); ctx.stroke();
        } else {
          const { rx, ry } = ring(w, h);
          ctx.strokeStyle = '#2B3B4E';
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.ellipse(w / 2, h / 2, rx, ry, 0, 0, 7); ctx.stroke();
          const half = (2.3 + (margin ?? 0)) * s;
          beams.forEach((beam, i) => {
            const p = handle(beam.angle, w, h);
            const t = (beam.angle * Math.PI) / 180;
            const [nx, ny] = [Math.cos(t) * half, Math.sin(t) * half];
            ctx.globalAlpha = beam.weight > 0 ? 1 : 0.35;
            ctx.strokeStyle = 'rgba(83,221,189,.5)';
            ctx.beginPath();
            for (const m of [-1, 1]) { ctx.moveTo(p.x + 0.8 * m * nx, p.y + 0.8 * m * ny); ctx.lineTo(p.ix + m * nx, p.iy + m * ny); }
            ctx.stroke();
            ctx.fillStyle = active === i ? INK : ACCENT;
            ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, 7); ctx.fill();
            ctx.fillStyle = PAGE;
            ctx.font = `600 13px ${SANS}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(i + 1), p.x, p.y + 0.5);
            ctx.globalAlpha = 1;
          });
        }
        ctx.fillStyle = INK_2;
        ctx.font = `12px ${SANS}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const title = ctx.measureText(TITLES[name]).width;
        ctx.fillStyle = 'rgba(11,16,24,.8)';
        ctx.fillRect(4, 3, title + 12, 21);
        ctx.fillStyle = INK_2;
        ctx.fillText(TITLES[name], 10, 7);
      }} />
  );
}

export const structureName = (id: string) => (id === 'body' ? 'Rest of the water' : ORGANS[id as keyof typeof ORGANS].name);
