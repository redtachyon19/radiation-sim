import { useMemo } from 'react';
import { BODY } from '../body/model/phantom.ts';
import { Canvas, fit } from './Canvas.tsx';
import { limbOutlines, scoutImage } from './scout.ts';
import { ACCENT, INK_2, SANS } from './theme.ts';

const VIEW = { left: -31, right: 31, bottom: -30, top: 94 };

export function BodyMap({ z, onChange }: { z: number; onChange: (z: number) => void }) {
  const image = useMemo(scoutImage, []);
  const limbs = useMemo(limbOutlines, []);
  const place = (w: number, h: number) => fit(w, h, VIEW.right - VIEW.left, VIEW.top - VIEW.bottom, 4);
  const pick = (_x: number, y: number, w: number, h: number) => {
    const f = place(w, h);
    onChange(+Math.max(BODY.bottom + 1, Math.min(BODY.top - 1, VIEW.top - (y - f.y) / f.scale)).toFixed(1));
  };
  return (
    <Canvas className="body-map" cursor="ns-resize" label={`Body map with the scan level at ${z} centimetres. Arms and legs are work in progress.`}
      onDown={(x, y, w, h, e) => { (e.target as Element).setPointerCapture(e.pointerId); pick(x, y, w, h); }}
      onMove={(x, y, w, h, e) => { if (e.buttons) pick(x, y, w, h); }}
      paint={(ctx, w, h) => {
        const f = place(w, h);
        const X = (x: number) => f.x + (x - VIEW.left) * f.scale;
        const Y = (v: number) => f.y + (VIEW.top - v) * f.scale;
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, w, Y(VIEW.bottom)); ctx.clip();
        ctx.fillStyle = '#1A2230';
        ctx.strokeStyle = '#4A5563';
        ctx.setLineDash([3, 3]);
        for (const outline of limbs) {
          ctx.beginPath();
          outline.forEach((q, i) => (i ? ctx.lineTo(X(q.x), Y(q.z)) : ctx.moveTo(X(q.x), Y(q.z))));
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
        ctx.drawImage(image, X(-22), Y(BODY.top), 44 * f.scale, BODY.top * f.scale);
        ctx.fillStyle = INK_2;
        ctx.font = `11px ${SANS}`;
        ctx.textAlign = 'center';
        ctx.fillText('Arms and legs:', X(0), Y(-17));
        ctx.fillText('work in progress', X(0), Y(-17) + 14);
        ctx.strokeStyle = ACCENT;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(X(-24), Y(z)); ctx.lineTo(X(24), Y(z)); ctx.stroke();
        ctx.fillStyle = ACCENT;
        ctx.beginPath(); ctx.arc(X(24), Y(z), 5, 0, 7); ctx.fill();
      }} />
  );
}
