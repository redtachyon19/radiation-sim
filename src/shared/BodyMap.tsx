import { EXTENT, HALF_WIDTH, type Anatomy, type Sex } from '../body/model/anatomy.ts';
import { Canvas, fit } from './Canvas.tsx';
import { scoutImage } from './scout.ts';
import { ACCENT } from './theme.ts';

const MARGIN = 3;

export function BodyMap({ sex, anatomy, z, onChange }: { sex: Sex; anatomy: Anatomy | null; z: number; onChange: (z: number) => void }) {
  const [bottom, top] = EXTENT[sex];
  const place = (w: number, h: number) => fit(w, h, 2 * HALF_WIDTH, top - bottom + 2 * MARGIN);
  const pick = (_x: number, y: number, w: number, h: number) => {
    const f = place(w, h);
    onChange(+Math.max(bottom + 1, Math.min(top - 0.6, top + MARGIN - (y - f.y) / f.scale)).toFixed(1));
  };
  return (
    <Canvas className="body-map" cursor="ns-resize" label={`Body map with the scan level at ${z} centimeters. The arms are faint because they are raised out of the way for a scan.`}
      onDown={(x, y, w, h, e) => { (e.target as Element).setPointerCapture(e.pointerId); pick(x, y, w, h); }}
      onMove={(x, y, w, h, e) => { if (e.buttons) pick(x, y, w, h); }}
      paint={(ctx, w, h) => {
        const f = place(w, h);
        const Y = (v: number) => f.y + (top + MARGIN - v) * f.scale;
        const width = 2 * HALF_WIDTH * f.scale;
        if (anatomy) ctx.drawImage(scoutImage(anatomy), f.x, Y(top), width, (top - bottom) * f.scale);
        ctx.strokeStyle = ACCENT;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(f.x - 6, Y(z)); ctx.lineTo(f.x + width + 6, Y(z)); ctx.stroke();
        ctx.fillStyle = ACCENT;
        ctx.beginPath(); ctx.arc(f.x + width + 6, Y(z), 5, 0, 7); ctx.fill();
      }} />
  );
}
