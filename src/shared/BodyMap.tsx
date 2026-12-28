import { BODY, type Anatomy } from '../body/model/anatomy.ts';
import { Canvas, fit } from './Canvas.tsx';
import { scoutImage } from './scout.ts';
import { ACCENT } from './theme.ts';

const MARGIN = 3;

export function BodyMap({ anatomy, z, onChange }: { anatomy: Anatomy | null; z: number; onChange: (z: number) => void }) {
  const place = (w: number, h: number) => fit(w, h, 2 * BODY.halfWidth, BODY.top + 2 * MARGIN);
  const pick = (_x: number, y: number, w: number, h: number) => {
    const f = place(w, h);
    onChange(+Math.max(BODY.bottom + 1, Math.min(BODY.top - 0.6, BODY.top + MARGIN - (y - f.y) / f.scale)).toFixed(1));
  };
  return (
    <Canvas className="body-map" cursor="ns-resize" label={`Body map with the scan level at ${z} centimeters. The arms are faint because they are raised out of the way for a scan.`}
      onDown={(x, y, w, h, e) => { (e.target as Element).setPointerCapture(e.pointerId); pick(x, y, w, h); }}
      onMove={(x, y, w, h, e) => { if (e.buttons) pick(x, y, w, h); }}
      paint={(ctx, w, h) => {
        const f = place(w, h);
        const Y = (v: number) => f.y + (BODY.top + MARGIN - v) * f.scale;
        const width = 2 * BODY.halfWidth * f.scale;
        if (anatomy) ctx.drawImage(scoutImage(anatomy), f.x, Y(BODY.top), width, BODY.top * f.scale);
        ctx.strokeStyle = ACCENT;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(f.x - 6, Y(z)); ctx.lineTo(f.x + width + 6, Y(z)); ctx.stroke();
        ctx.fillStyle = ACCENT;
        ctx.beginPath(); ctx.arc(f.x + width + 6, Y(z), 5, 0, 7); ctx.fill();
      }} />
  );
}
