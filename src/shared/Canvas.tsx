import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';

export type Paint = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
export type Pointer = (x: number, y: number, width: number, height: number, event: PointerEvent) => void;

export function Canvas(p: {
  label: string; paint: Paint; className?: string; children?: ReactNode; cursor?: string;
  onDown?: Pointer; onMove?: Pointer; onUp?: () => void; onLeave?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(p.paint);
  latest.current = p.paint;
  const request = useRef(() => {});
  useEffect(() => {
    let id = 0;
    const draw = () => {
      id = 0;
      if (!host.current || !canvas.current) return;
      const el = canvas.current;
      const ratio = Math.min(2, devicePixelRatio || 1);
      const w = host.current.clientWidth;
      const h = host.current.clientHeight;
      if (w < 2 || h < 2) return;
      if (el.width !== Math.round(w * ratio) || el.height !== Math.round(h * ratio)) {
        el.width = Math.round(w * ratio);
        el.height = Math.round(h * ratio);
      }
      const ctx = el.getContext('2d')!;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);
      latest.current(ctx, w, h);
    };
    request.current = () => { id ||= requestAnimationFrame(draw); };
    const observer = new ResizeObserver(() => { cancelAnimationFrame(id); draw(); });
    observer.observe(host.current!);
    return () => { observer.disconnect(); cancelAnimationFrame(id); };
  }, []);
  useEffect(() => request.current());
  const send = (f?: Pointer) => f && ((e: PointerEvent) => {
    const box = host.current!.getBoundingClientRect();
    f(e.clientX - box.left, e.clientY - box.top, box.width, box.height, e);
  });
  return (
    <div className={`canvas ${p.className ?? ''}`} ref={host}>
      <canvas ref={canvas} role="img" aria-label={p.label} style={{ cursor: p.cursor }}
        onPointerDown={send(p.onDown)} onPointerMove={send(p.onMove)} onPointerUp={p.onUp} onPointerLeave={p.onLeave} />
      {p.children}
    </div>
  );
}

export interface Fit { x: number; y: number; scale: number }

export function fit(width: number, height: number, w: number, h: number, pad = 0): Fit {
  const scale = Math.min((width - 2 * pad) / w, (height - 2 * pad) / h);
  return { scale, x: (width - w * scale) / 2, y: (height - h * scale) / 2 };
}

/** The circle both simulators draw their slice in. It sits `pad` pixels inside the canvas, and the slice a little inside it. */
export const RING = 1.06;
export function circle(w: number, h: number, field: number, pad: number) {
  const { scale } = fit(w, h, field * RING, field * RING, pad);
  return { scale, slice: (field / 2) * scale, ring: (field / 2) * RING * scale };
}

export function bitmap(width: number, height: number, fill: (data: Uint8ClampedArray) => void): OffscreenCanvas {
  const c = new OffscreenCanvas(width, height);
  const image = new ImageData(width, height);
  fill(image.data);
  c.getContext('2d')!.putImageData(image, 0, 0);
  return c;
}
