import { useMemo, type ReactNode } from 'react';
import { Canvas, bitmap, fit } from '../../shared/Canvas.tsx';
import { ACCENT, INK_2, LINE, SANS } from '../../shared/theme.ts';
import { GEOMETRY, WINDOWS, type WindowName } from '../model/settings.ts';
import type { ScanMessage } from '../worker/worker.ts';

export type Display = 'measured' | 'truth' | 'error';
export const ERROR_RANGE = 200;
const FIELD = GEOMETRY.fieldOfView;

export function ScanImage({ scan, views, status, windowName, display = 'measured', overlay, onPick, onHover, children }: {
  scan: ScanMessage | null; views: number; status: string; windowName: WindowName; display?: Display; children?: ReactNode;
  overlay?: (ctx: CanvasRenderingContext2D, scale: number) => void;
  onPick?: (x: number, y: number, dragging: boolean) => void; onHover?: (at: [number, number] | null) => void;
}) {
  const picture = useMemo(() => {
    if (!scan) return null;
    const { center, width } = WINDOWS[windowName];
    const truth = scan.result?.truth.hounsfield;
    return bitmap(scan.size, scan.size, (data) => {
      for (let i = 0; i < scan.hounsfield.length; i++) {
        const v = scan.hounsfield[i];
        const t = truth?.[i] ?? 0;
        if (display === 'error') {
          const f = Math.max(-1, Math.min(1, (v - t) / ERROR_RANGE));
          const pole = f > 0 ? [231, 102, 36] : [51, 140, 237];
          for (let k = 0; k < 3; k++) data[i * 4 + k] = 28 + Math.abs(f) * (pole[k] - 28);
        } else data.fill(255 * Math.max(0, Math.min(1, ((display === 'truth' ? t : v) - center) / width + 0.5)), i * 4, i * 4 + 3);
        data[i * 4 + 3] = 255;
      }
    });
  }, [scan, windowName, display]);
  const place = (w: number, h: number) => fit(w, h, FIELD * 1.08, FIELD * 1.08, 2);
  const locate = (x: number, y: number, w: number, h: number): [number, number] => {
    const f = place(w, h);
    return [(x - w / 2) / f.scale, (y - h / 2) / f.scale];
  };
  return (
    <Canvas className="main" label={`CT image, ${status}`} cursor="crosshair"
      onDown={(x, y, w, h) => onPick?.(...locate(x, y, w, h), false)}
      onMove={(x, y, w, h, e) => { const p = locate(x, y, w, h); onHover?.(p); if (e.buttons) onPick?.(...p, true); }}
      onLeave={() => onHover?.(null)}
      paint={(ctx, w, h) => {
        const f = place(w, h);
        const r = (FIELD / 2) * f.scale;
        const [cx, cy] = [w / 2, h / 2];
        if (picture) {
          ctx.save();
          ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.clip();
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(picture, cx - r, cy - r, 2 * r, 2 * r);
          ctx.restore();
        }
        ctx.strokeStyle = LINE;
        ctx.lineWidth = 1;
        const ring = r * 1.04;
        ctx.beginPath(); ctx.arc(cx, cy, ring, 0, 7); ctx.stroke();
        if (scan?.phase === 'scanning') {
          const t = (2 * Math.PI * scan.view) / views;
          const [sx, sy] = [cx + ring * Math.sin(t), cy - ring * Math.cos(t)];
          ctx.strokeStyle = ACCENT;
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(cx, cy, ring, -Math.PI / 2, -Math.PI / 2 + t); ctx.stroke();
          ctx.fillStyle = 'rgba(255,209,102,.12)';
          ctx.beginPath(); ctx.moveTo(sx, sy); ctx.arc(cx, cy, ring, t + Math.PI / 2 - 0.85, t + Math.PI / 2 + 0.85); ctx.closePath(); ctx.fill();
          ctx.fillStyle = ACCENT;
          ctx.beginPath(); ctx.arc(sx, sy, 6, 0, 7); ctx.fill();
        } else if (scan && overlay) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(f.scale, f.scale);
          overlay(ctx, f.scale);
          ctx.restore();
        }
        ctx.fillStyle = INK_2;
        ctx.font = `12px ${SANS}`;
        ctx.textAlign = 'left';
        ctx.fillText('Right side of body', 14, h - 12);
        ctx.textAlign = 'right';
        ctx.fillText('Left side of body', w - 14, h - 12);
      }}>{children}</Canvas>
  );
}

export function Sinogram({ scan, views }: { scan: ScanMessage | null; views: number }) {
  const image = useMemo(() => {
    if (!scan) return null;
    const n = GEOMETRY.detectors;
    const taken = scan.sinogram.length / n;
    let top = 0.1;
    for (const v of scan.sinogram) top = Math.max(top, v);
    return bitmap(Math.max(1, taken), n, (data) => {
      for (let v = 0; v < taken; v++) for (let d = 0; d < n; d++) {
        const p = (d * taken + v) * 4;
        data.fill(255 * Math.max(0, scan.sinogram[v * n + d] / top), p, p + 3);
        data[p + 3] = 255;
      }
    });
  }, [scan]);
  return (
    <div className="strip">
      <Canvas label="Raw measurements, one column per angle" paint={(ctx, w, h) => {
        if (image && scan) ctx.drawImage(image, 0, 0, w * (scan.phase === 'scanning' ? scan.view / views : 1), h);
      }} />
      <p><b>All the scanner ever measures.</b> Each column is one angle. Brighter means more X-rays were stopped. The picture above is calculated from this alone.</p>
    </div>
  );
}
