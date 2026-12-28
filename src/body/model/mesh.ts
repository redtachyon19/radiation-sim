import type { OrganId } from './organs.ts';
import { level, type Ellipse, type Section, type Shape } from './shapes.ts';

export interface Mesh { positions: Float32Array; indices: Uint32Array }

const signed = (e: Ellipse, x: number, y: number) => (Math.sqrt(level(e, x, y)) - 1) * Math.min(e.a, e.b);

function field(s: Section, x: number, y: number): number {
  let f = signed(s, x, y);
  if (s.hole) f = Math.max(f, -signed(s.hole, x, y));
  return Math.max(f, y - s.hi, s.lo - y);
}

export function surface(values: Float32Array, size: [number, number, number], d: number, origin: [number, number, number]): Mesh {
  const [nx, ny, nz] = size;
  const slot = new Int32Array(values.length).fill(-1);
  const positions: number[] = [];
  const indices: number[] = [];
  const stride = [1, nx, nx * ny];
  const corner = Array.from({ length: 8 }, (_, c) => (c & 1) + ((c >> 1) & 1) * nx + ((c >> 2) & 1) * nx * ny);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = i + nx * (j + ny * k);
    let inside = 0;
    for (let c = 0; c < 8; c++) if (values[v + corner[c]] < 0) inside |= 1 << c;
    if (inside === 0 || inside === 255) continue;
    const sum = [0, 0, 0];
    let n = 0;
    for (let a = 0; a < 8; a++) for (let axis = 0; axis < 3; axis++) {
      const b = a | (1 << axis);
      if (b === a || ((inside >> a) & 1) === ((inside >> b) & 1)) continue;
      const [p, q] = [values[v + corner[a]], values[v + corner[b]]];
      const t = p / (p - q);
      for (let m = 0; m < 3; m++) sum[m] += ((a >> m) & 1) + (m === axis ? t : 0);
      n++;
    }
    slot[v] = positions.length / 3;
    positions.push(origin[0] + (i + sum[0] / n) * d, origin[1] + (j + sum[1] / n) * d, origin[2] + (k + sum[2] / n) * d);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = i + nx * (j + ny * k);
    for (let axis = 0; axis < 3; axis++) {
      const p = values[v] < 0;
      if (p === values[v + stride[axis]] < 0) continue;
      const [s, t] = [stride[(axis + 1) % 3], stride[(axis + 2) % 3]];
      const quad = [slot[v], slot[v - s], slot[v - s - t], slot[v - t]];
      if (quad.some((q) => q < 0)) continue;
      const [a, b, c, e] = p ? quad : [quad[0], quad[3], quad[2], quad[1]];
      indices.push(a, b, c, a, c, e);
    }
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

export function shapeSurface(shapes: Pick<Shape, 'zMin' | 'zMax' | 'section'>[], d: number): Mesh {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const s of shapes) {
    for (let i = 0; i <= 16; i++) {
      const e = s.section(s.zMin + ((s.zMax - s.zMin) * (i + 0.01)) / 16.02);
      if (!e) continue;
      const [rx, ry] = [Math.hypot(e.a * e.cos, e.b * e.sin), Math.hypot(e.a * e.sin, e.b * e.cos)];
      box[0] = Math.min(box[0], e.cx - rx); box[3] = Math.max(box[3], e.cx + rx);
      box[1] = Math.min(box[1], Math.max(e.lo, e.cy - ry)); box[4] = Math.max(box[4], Math.min(e.hi, e.cy + ry));
    }
    box[2] = Math.min(box[2], s.zMin); box[5] = Math.max(box[5], s.zMax);
  }
  const origin = [0, 1, 2].map((i) => box[i] - 2.5 * d) as [number, number, number];
  const size = [0, 1, 2].map((i) => Math.ceil((box[i + 3] - box[i]) / d) + 6) as [number, number, number];
  const [nx, ny, nz] = size;
  const values = new Float32Array(nx * ny * nz).fill(1);
  for (let k = 0; k < nz; k++) {
    const z = origin[2] + k * d;
    for (const s of shapes) {
      const e = z > s.zMin && z < s.zMax ? s.section(z) : null;
      if (!e) continue;
      const cap = Math.max(s.zMin - z, z - s.zMax);
      const reach = Math.max(e.a, e.b) + 2 * d;
      const i0 = Math.max(0, Math.floor((e.cx - reach - origin[0]) / d));
      const i1 = Math.min(nx - 1, Math.ceil((e.cx + reach - origin[0]) / d));
      const j0 = Math.max(0, Math.floor((Math.max(e.lo, e.cy - reach) - origin[1]) / d) - 2);
      const j1 = Math.min(ny - 1, Math.ceil((Math.min(e.hi, e.cy + reach) - origin[1]) / d) + 2);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const v = i + nx * (j + ny * k);
        values[v] = Math.min(values[v], Math.max(cap, field(e, origin[0] + i * d, origin[1] + j * d)));
      }
    }
  }
  return surface(values, size, d, origin);
}

const DETAIL: Partial<Record<OrganId, number>> = { body: 0.55, lungs: 0.4, liver: 0.4, brain: 0.4, skull: 0.28, spine: 0.24, ribs: 0.24, pelvis: 0.3, cord: 0.25 };
const HIDDEN: Partial<Record<OrganId, string[]>> = { body: ['fat', 'muscle'], ribs: ['fat', 'muscle'], lungs: ['blood'], eyes: ['fat'], airway: ['cartilage'], brain: ['water'] };

export function organSurface(shapes: Shape[], organ: OrganId): Mesh {
  return shapeSurface(shapes.filter((s) => s.organ === organ && !HIDDEN[organ]?.includes(s.material)), DETAIL[organ] ?? 0.3);
}
