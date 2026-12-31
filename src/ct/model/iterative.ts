import { detectorOffset, viewAngle } from './scanner.ts';
import { GEOMETRY, type Geometry } from './settings.ts';

function walk(g: Geometry, size: number, angle: number, detector: number, visit: (index: number, weight: number) => void): void {
  const { sourceDistance: D, fieldOfView: field } = g;
  const pixel = field / size;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const u = detectorOffset(detector, g);
  const norm = Math.hypot(u, D);
  const dx = (u * c - D * s) / norm;
  const dy = (u * s + D * c) / norm;
  const steep = Math.abs(dy) > Math.abs(dx);
  const [main, side] = steep ? [dy, dx] : [dx, dy];
  const [o1, o2] = steep ? [-D * c, D * s] : [D * s, -D * c];
  const length = pixel / Math.abs(main);
  const slope = side / main;
  for (let k = 0; k < size; k++) {
    const p = (k + 0.5) * pixel - field / 2;
    const q = (o2 + (p - o1) * slope + field / 2) / pixel - 0.5;
    const i = Math.floor(q);
    if (i < 0 || i >= size - 1) continue;
    const f = q - i;
    visit(steep ? k * size + i : i * size + k, length * (1 - f));
    visit(steep ? k * size + i + 1 : (i + 1) * size + k, length * f);
  }
}

export function forwardProject(image: Float32Array, size: number, angle: number, g: Geometry = GEOMETRY): Float32Array {
  const out = new Float32Array(g.detectors);
  for (let d = 0; d < out.length; d++) {
    let sum = 0;
    walk(g, size, angle, d, (i, w) => { sum += w * image[i]; });
    out[d] = sum;
  }
  return out;
}

function reduceVariation(image: Float32Array, size: number, scale: number): void {
  const step = new Float32Array(image.length);
  const eps = 1e-6;
  for (let round = 0; round < 8; round++) {
    let norm = 0;
    for (let j = 1; j < size - 1; j++) {
      for (let i = 1; i < size - 1; i++) {
        const k = j * size + i;
        const v = image[k];
        const right = image[k + 1] - v;
        const down = image[k + size] - v;
        const left = v - image[k - 1];
        const up = v - image[k - size];
        const leftDown = image[k - 1 + size] - image[k - 1];
        const upRight = image[k - size + 1] - image[k - size];
        const g = left / Math.sqrt(left * left + leftDown * leftDown + eps)
          + up / Math.sqrt(up * up + upRight * upRight + eps)
          - (right + down) / Math.sqrt(right * right + down * down + eps);
        step[k] = g;
        norm += g * g;
      }
    }
    const f = scale / Math.sqrt(norm || 1);
    for (let k = 0; k < image.length; k++) image[k] -= f * step[k];
  }
}

export interface IterativeSolver { image: Float32Array; iterate: () => number }

export function createIterative(sinogram: Float32Array[], size: number, smoothing: number, g: Geometry = GEOMETRY): IterativeSolver {
  const image = new Float32Array(size * size);
  const views = sinogram.length;
  const subsets = Math.max(1, Math.round(views / 12));
  let iteration = 0;
  return {
    image,
    iterate: () => {
      const relaxation = 0.9 * 0.97 ** iteration++;
      const before = image.slice();
      let squared = 0;
      for (let pass = 0; pass < subsets; pass++) {
        const subset = (pass * 7) % subsets;
        const start = gcd(7, subsets) === 1 ? subset : pass;
        const change = new Float32Array(image.length);
        const weight = new Float32Array(image.length);
        for (let v = start; v < views; v += subsets) {
          const angle = viewAngle(v, views);
          for (let d = 0; d < g.detectors; d++) {
            let sum = 0;
            let length = 0;
            walk(g, size, angle, d, (i, w) => { sum += w * image[i]; length += w; });
            if (length === 0) continue;
            const residual = sinogram[v][d] - sum;
            squared += residual * residual;
            const correction = residual / length;
            walk(g, size, angle, d, (i, w) => { change[i] += w * correction; weight[i] += w; });
          }
        }
        for (let i = 0; i < image.length; i++) {
          if (weight[i] > 0) image[i] = Math.max(0, image[i] + (relaxation * change[i]) / weight[i]);
        }
      }
      if (smoothing > 0) {
        let moved = 0;
        for (let i = 0; i < image.length; i++) moved += (image[i] - before[i]) ** 2;
        reduceVariation(image, size, 0.12 * smoothing * Math.sqrt(moved));
      }
      return Math.sqrt(squared / (views * g.detectors));
    },
  };
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
