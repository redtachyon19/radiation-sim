import { AIR, MATERIALS, materialIndex } from '../../body/model/materials.ts';
import { contains, type Ellipse, type Section, type Shape } from '../../body/model/shapes.ts';

export interface SliceShape { section: Section; material: number }

export const sliceShapes = (shapes: Shape[], z: number): SliceShape[] => shapes.flatMap((s) => {
  const section = z >= s.zMin && z <= s.zMax ? s.section(z) : null;
  return section ? [{ section, material: materialIndex(s.material) }] : [];
});

export function materialAt(slice: SliceShape[], x: number, y: number): number {
  for (let i = slice.length - 1; i >= 0; i--) if (contains(slice[i].section, x, y)) return slice[i].material;
  return AIR;
}

const hit = [0, 0];

function crossing(e: Ellipse, ox: number, oy: number, dx: number, dy: number): boolean {
  const px = ox - e.cx;
  const py = oy - e.cy;
  const u = (px * e.cos + py * e.sin) / e.a;
  const v = (py * e.cos - px * e.sin) / e.b;
  const du = (dx * e.cos + dy * e.sin) / e.a;
  const dv = (dy * e.cos - dx * e.sin) / e.b;
  const a = du * du + dv * dv;
  const b = u * du + v * dv;
  const disc = b * b - a * (u * u + v * v - 1);
  if (disc <= 0) return false;
  const root = Math.sqrt(disc);
  hit[0] = (-b - root) / a;
  hit[1] = (-b + root) / a;
  return true;
}

export class RayTracer {
  readonly lengths = new Float64Array(MATERIALS.length);
  private free = new Float64Array(512);
  private next = new Float64Array(512);
  private count = 0;
  private slice: SliceShape[];

  constructor(slice: SliceShape[]) { this.slice = slice; }

  trace(ox: number, oy: number, dx: number, dy: number): Float64Array {
    this.lengths.fill(0);
    this.free[0] = 0;
    this.free[1] = 1e4;
    this.count = 1;
    for (let i = this.slice.length - 1; i >= 0 && this.count > 0; i--) {
      const { section: s, material } = this.slice[i];
      if (!crossing(s, ox, oy, dx, dy)) continue;
      let [t0, t1] = hit;
      if (s.lo !== -Infinity || s.hi !== Infinity) {
        if (Math.abs(dy) < 1e-12) {
          if (oy < s.lo || oy > s.hi) continue;
        } else {
          const p = (s.lo - oy) / dy;
          const q = (s.hi - oy) / dy;
          t0 = Math.max(t0, Math.min(p, q));
          t1 = Math.min(t1, Math.max(p, q));
        }
      }
      if (t1 <= t0) continue;
      if (s.hole && crossing(s.hole, ox, oy, dx, dy)) {
        const [h0, h1] = hit;
        this.claim(t0, Math.min(t1, h0), material);
        this.claim(Math.max(t0, h1), t1, material);
      } else this.claim(t0, t1, material);
    }
    return this.lengths;
  }

  private claim(t0: number, t1: number, material: number): void {
    if (t1 <= t0) return;
    const { free, next } = this;
    let n = 0;
    let taken = 0;
    for (let k = 0; k < this.count; k++) {
      const a = free[2 * k];
      const b = free[2 * k + 1];
      if (t1 <= a || t0 >= b) {
        next[2 * n] = a; next[2 * n + 1] = b; n++;
        continue;
      }
      taken += Math.min(b, t1) - Math.max(a, t0);
      if (t0 > a) { next[2 * n] = a; next[2 * n + 1] = t0; n++; }
      if (t1 < b) { next[2 * n] = t1; next[2 * n + 1] = b; n++; }
    }
    this.lengths[material] += taken;
    this.free = next;
    this.next = free;
    this.count = n;
  }
}
