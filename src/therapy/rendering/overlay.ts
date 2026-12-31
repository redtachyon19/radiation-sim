import { MINT, YELLOW } from '../../shared/theme.ts';
import { AIR } from '../../body/model/materials.ts';
import type { Volume } from '../../body/model/voxels.ts';
import { bitmap } from '../../shared/Canvas.tsx';
import { css, lut } from '../../shared/colorMaps.ts';
import { PLANE_AXES, type Plane } from '../../shared/planes.ts';

export function sampleDose(volume: Volume, dose: Float32Array, plane: Plane, at: number): Float32Array {
  const g = volume.grid;
  const [a, b, c] = PLANE_AXES[plane.name];
  const count = [g.nx, g.ny, g.nz];
  const start = [g.x0, g.y0, g.z0];
  const stride = [1, g.nx, g.nx * g.ny];
  const locate = (x: number, axis: number): [number, number, number] => {
    const p = Math.max(0, Math.min(count[axis] - 1, (x - start[axis]) / g.d - 0.5));
    const i = Math.min(count[axis] - 2, Math.floor(p));
    return [i * stride[axis], (i + 1) * stride[axis], p - i];
  };
  const [c0, c1, ct] = locate(at, c);
  const out = new Float32Array(plane.width * plane.height);
  const across = Array.from({ length: plane.width }, (_, i) => locate(plane.left + (i + 0.5) * plane.d, a));
  for (let j = 0; j < plane.height; j++) {
    const [b0, b1, bt] = locate(b === 2 ? plane.top - (j + 0.5) * plane.d : plane.top + (j + 0.5) * plane.d, b);
    for (let i = 0; i < plane.width; i++) {
      const [a0, a1, t] = across[i];
      let sum = 0;
      let weight = 0;
      for (const [vc, wc] of [[c0, 1 - ct], [c1, ct]]) for (const [vb, wb] of [[b0, 1 - bt], [b1, bt]]) for (const [va, wa] of [[a0, 1 - t], [a1, t]]) {
        const v = va + vb + vc;
        if (volume.material[v] === AIR) continue;
        sum += wa * wb * wc * dose[v];
        weight += wa * wb * wc;
      }
      out[j * plane.width + i] = weight > 0 ? sum / weight : 0;
    }
  }
  return out;
}

/** Below this share of the prescription the dose is not drawn. */
const FAINT = 0.04;
const shade = (f: number) => Math.min(1, 0.18 + (0.76 * f) / 1.1);
/** The color of a dose, given as a share of the prescription, or null if it is too low to be drawn. */
export const doseColor = (f: number) => (f < FAINT ? null : css('magma', shade(f)));
/** From mint at −1 to yellow at 1. */
export const differenceColor = (f: number) => `rgba(${(f > 0 ? YELLOW : MINT).join()}, ${Math.min(1, Math.abs(f)).toFixed(3)})`;

export const doseWash = (plane: Plane, dose: Float32Array, prescription: number, inside: (i: number) => boolean) => {
  const colors = lut('magma');
  return bitmap(plane.width, plane.height, (data) => {
    dose.forEach((v, i) => {
      const f = v / prescription;
      if (f < FAINT || !inside(i)) return;
      const k = Math.round(shade(f) * 255) * 4;
      data[i * 4] = colors[k]; data[i * 4 + 1] = colors[k + 1]; data[i * 4 + 2] = colors[k + 2];
      data[i * 4 + 3] = 255 * Math.min(0.72, 0.05 + f * 1.1);
    });
  });
};

export const differenceWash = (plane: Plane, change: Float32Array, limit: number, inside: (i: number) => boolean) => bitmap(plane.width, plane.height, (data) => {
  change.forEach((v, i) => {
    if (!inside(i)) return;
    const f = Math.max(-1, Math.min(1, v / limit));
    const pole = f > 0 ? YELLOW : MINT;
    for (let k = 0; k < 3; k++) data[i * 4 + k] = pole[k];
    data[i * 4 + 3] = 235 * Math.abs(f);
  });
});

export function contourPath(width: number, height: number, value: (i: number) => number, at: number): Path2D {
  const path = new Path2D();
  const cut = (p: number, q: number) => (at - p) / (q - p);
  for (let j = 0; j < height - 1; j++) {
    for (let i = 0; i < width - 1; i++) {
      const k = j * width + i;
      const [a, b, c, d] = [value(k), value(k + 1), value(k + width + 1), value(k + width)];
      const code = (a >= at ? 1 : 0) | (b >= at ? 2 : 0) | (c >= at ? 4 : 0) | (d >= at ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const [x, y] = [i + 0.5, j + 0.5];
      const top = () => [x + cut(a, b), y];
      const right = () => [x + 1, y + cut(b, c)];
      const bottom = () => [x + cut(d, c), y + 1];
      const left = () => [x, y + cut(a, d)];
      const line = (p: number[], q: number[]) => { path.moveTo(p[0], p[1]); path.lineTo(q[0], q[1]); };
      const same = Math.min(code, 15 - code);
      if (same === 1) line(left(), top());
      else if (same === 2) line(top(), right());
      else if (same === 3) line(left(), right());
      else if (same === 4) line(right(), bottom());
      else if (same === 6) line(top(), bottom());
      else if (same === 7) line(left(), bottom());
      else if (same === 5) { line(left(), top()); line(right(), bottom()); }
    }
  }
  return path;
}
