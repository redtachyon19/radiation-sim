import { cutLayer, type Layer, type Patient } from '../../body/model/anatomy.ts';
import { AIR, MATERIALS } from '../../body/model/materials.ts';

export interface Slice {
  trace: (ox: number, oy: number, dx: number, dy: number) => Float64Array;
  materialAt: (x: number, y: number) => number;
}

export function discSlice(radius: number, material: number, x = 0, y = 0): Slice {
  const lengths = new Float64Array(MATERIALS.length);
  return {
    trace: (ox, oy, dx, dy) => {
      const b = (x - ox) * dx + (y - oy) * dy;
      const inside = radius ** 2 - (x - ox) ** 2 - (y - oy) ** 2 + b * b;
      lengths[material] = inside > 0 ? 2 * Math.sqrt(inside) : 0;
      return lengths;
    },
    materialAt: (px, py) => (Math.hypot(px - x, py - y) <= radius ? material : AIR),
  };
}

export function layerSlice({ nx, ny, d, x0, y0, material }: Layer): Slice {
  const lengths = new Float64Array(MATERIALS.length);
  let [i0, i1, j0, j1] = [nx, -1, ny, -1];
  material.forEach((m, v) => {
    if (m === AIR) return;
    const i = v % nx;
    const j = (v - i) / nx;
    i0 = Math.min(i0, i); i1 = Math.max(i1, i);
    j0 = Math.min(j0, j); j1 = Math.max(j1, j);
  });

  const trace = (ox: number, oy: number, dx: number, dy: number): Float64Array => {
    lengths.fill(0);
    let enter = 0;
    let leave = Infinity;
    for (const [o, w, low, high] of [[ox, dx, x0 + i0 * d, x0 + (i1 + 1) * d], [oy, dy, y0 + j0 * d, y0 + (j1 + 1) * d]]) {
      if (Math.abs(w) < 1e-12) {
        if (o < low || o > high) return lengths;
        continue;
      }
      const [a, b] = [(low - o) / w, (high - o) / w];
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
    }
    if (!(leave > enter)) return lengths;
    let i = Math.max(i0, Math.min(i1, Math.floor((ox + enter * dx - x0) / d + 1e-9 * Math.sign(dx))));
    let j = Math.max(j0, Math.min(j1, Math.floor((oy + enter * dy - y0) / d + 1e-9 * Math.sign(dy))));
    const [si, sj] = [dx > 0 ? 1 : -1, dy > 0 ? 1 : -1];
    const [ti, tj] = [Math.abs(d / dx), Math.abs(d / dy)];
    let ni = dx === 0 ? Infinity : (x0 + (i + (dx > 0 ? 1 : 0)) * d - ox) / dx;
    let nj = dy === 0 ? Infinity : (y0 + (j + (dy > 0 ? 1 : 0)) * d - oy) / dy;
    let t = enter;
    while (i >= i0 && i <= i1 && j >= j0 && j <= j1) {
      const m = material[j * nx + i];
      if (ni < nj) {
        lengths[m] += ni - t;
        t = ni; ni += ti; i += si;
      } else {
        lengths[m] += nj - t;
        t = nj; nj += tj; j += sj;
      }
    }
    return lengths;
  };
  const materialAt = (x: number, y: number): number => {
    const i = Math.floor((x - x0) / d);
    const j = Math.floor((y - y0) / d);
    return i < 0 || j < 0 || i >= nx || j >= ny ? AIR : material[j * nx + i];
  };
  return { trace, materialAt };
}

export const bodySlice = (patient: Patient, z: number): Slice => layerSlice(cutLayer(patient, z));
