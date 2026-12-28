import type { MaterialName } from './materials.ts';
import type { OrganId } from './organs.ts';

export interface Ellipse { cx: number; cy: number; a: number; b: number; cos: number; sin: number }

export interface Section extends Ellipse { lo: number; hi: number; hole: Ellipse | null }

export interface Shape {
  organ: OrganId;
  material: MaterialName;
  zMin: number;
  zMax: number;
  section: (z: number) => Section | null;
}

export type Station = [z: number, cx: number, cy: number, a: number, b: number];
type Slicer = Pick<Shape, 'zMin' | 'zMax' | 'section'>;
type Vec3 = [number, number, number];

const solid = (cx: number, cy: number, a: number, b: number, angle = 0): Section =>
  ({ cx, cy, a, b, cos: Math.cos(angle), sin: Math.sin(angle), lo: -Infinity, hi: Infinity, hole: null });

export function interpolator(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length;
  const slope = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]));
  const tangent = ys.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    const [p, q] = [slope[i - 1], slope[i]];
    return p * q <= 0 ? 0 : (2 * p * q) / (p + q);
  });
  return (x) => {
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = Math.max(0, Math.min(1, (x - xs[i]) / h));
    const u = 1 - t;
    return u * u * (1 + 2 * t) * ys[i] + t * t * (3 - 2 * t) * ys[i + 1]
      + h * t * u * (u * tangent[i] - t * tangent[i + 1]);
  };
}

export function loft(stations: Station[], inset = 0, angle = 0): Slicer {
  const z = stations.map((s) => s[0]);
  const [cx, cy, a, b] = [1, 2, 3, 4].map((k) => interpolator(z, stations.map((s) => s[k])));
  const zMin = z[0];
  const zMax = z[z.length - 1];
  return {
    zMin, zMax,
    section: (h) => {
      if (h < zMin || h > zMax) return null;
      const [p, q] = [a(h) - inset, b(h) - inset];
      return p > 0.02 && q > 0.02 ? solid(cx(h), cy(h), p, q, angle) : null;
    },
  };
}

function rotation([rx, ry, rz]: Vec3): number[][] {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  return [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx],
  ];
}

function quadric(center: Vec3, radii: Vec3, r: number[][]): Slicer {
  const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) =>
    radii.reduce((sum, radius, k) => sum + (r[i][k] * r[j][k]) / radius ** 2, 0)));
  const [p, q, s] = [m[0][0], m[0][1], m[1][1]];
  const det = p * s - q * q;
  const shiftX = -(s * m[0][2] - q * m[1][2]) / det;
  const shiftY = -(p * m[1][2] - q * m[0][2]) / det;
  const vertical = m[2][2] + m[0][2] * shiftX + m[1][2] * shiftY;
  const reach = 1 / Math.sqrt(vertical);
  const mean = (p + s) / 2;
  const spread = Math.hypot((p - s) / 2, q);
  const angle = 0.5 * Math.atan2(2 * q, p - s);
  const major = 1 / Math.sqrt(mean + spread);
  const minor = 1 / Math.sqrt(mean - spread);
  return {
    zMin: center[2] - reach, zMax: center[2] + reach,
    section: (z) => {
      const dz = z - center[2];
      const k = 1 - dz * dz * vertical;
      if (k <= 1e-4) return null;
      const f = Math.sqrt(k);
      return solid(center[0] + shiftX * dz, center[1] + shiftY * dz, major * f, minor * f, angle);
    },
  };
}

export const ellipsoid = (center: Vec3, radii: Vec3, turn: Vec3 = [0, 0, 0]): Slicer => quadric(center, radii, rotation(turn));

export function strut(from: Vec3, to: Vec3, radius: number, flat = radius): Slicer {
  const d = to.map((v, i) => v - from[i]);
  const length = Math.hypot(...d);
  const w = d.map((v) => v / length);
  const seed = Math.abs(w[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const cross = (u: number[], v: number[]) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const u0 = cross(seed, w);
  const u = u0.map((v) => v / Math.hypot(...u0));
  const v = cross(w, u);
  const center = from.map((x, i) => (x + to[i]) / 2) as Vec3;
  return quadric(center, [length / 2, radius, flat], [0, 1, 2].map((i) => [w[i], u[i], v[i]]));
}

export function shell(outer: Slicer, inner: Slicer): Slicer {
  return {
    ...outer,
    section: (z) => {
      const s = outer.section(z);
      return s && { ...s, hole: z >= inner.zMin && z <= inner.zMax ? inner.section(z) : null };
    },
  };
}

export function clip(source: Slicer, limits: (z: number) => [lo: number, hi: number], zMin = source.zMin, zMax = source.zMax): Slicer {
  return {
    zMin: Math.max(zMin, source.zMin), zMax: Math.min(zMax, source.zMax),
    section: (z) => {
      const s = source.section(z);
      if (!s) return null;
      const [lo, hi] = limits(z);
      return hi > lo ? { ...s, lo, hi } : null;
    },
  };
}

export function mirror(source: Slicer): Slicer {
  const flip = <T extends Ellipse>(e: T): T => ({ ...e, cx: -e.cx, sin: -e.sin });
  return {
    ...source,
    section: (z) => {
      const s = source.section(z);
      return s && { ...flip(s), hole: s.hole && flip(s.hole) };
    },
  };
}

export function level(e: Ellipse, x: number, y: number): number {
  const dx = x - e.cx;
  const dy = y - e.cy;
  return ((dx * e.cos + dy * e.sin) / e.a) ** 2 + ((dy * e.cos - dx * e.sin) / e.b) ** 2;
}

export const contains = (s: Section, x: number, y: number): boolean =>
  y >= s.lo && y <= s.hi && level(s, x, y) <= 1 && !(s.hole && level(s.hole, x, y) < 1);
