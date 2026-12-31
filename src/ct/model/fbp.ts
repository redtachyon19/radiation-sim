import { detectorOffset } from './scanner.ts';
import { GEOMETRY, type FilterName, type Geometry } from './settings.ts';

function fft(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const step = ((inverse ? 2 : -2) * Math.PI) / size;
    for (let k = 0; k < size / 2; k++) {
      const c = Math.cos(step * k);
      const s = Math.sin(step * k);
      for (let a = k; a < n; a += size) {
        const b = a + size / 2;
        const x = re[b] * c - im[b] * s;
        const y = re[b] * s + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y;
        re[a] += x; im[a] += y;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

function filterResponse(name: FilterName, n: number, pitch: number): Float64Array {
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  re[0] = 1 / (4 * pitch);
  for (let k = 1; k < n / 2; k += 2) re[k] = re[n - k] = -1 / (k * k * Math.PI ** 2 * pitch);
  fft(re, im, false);
  return re.map((ramp, i) => {
    const f = Math.min(i, n - i) / (n / 2);
    if (name === 'none') return 0.08 / pitch;
    if (name === 'shepp-logan') return ramp * (f === 0 ? 1 : Math.sin((Math.PI * f) / 2) / ((Math.PI * f) / 2));
    if (name === 'hann') return ramp * (0.5 + 0.5 * Math.cos(Math.PI * f));
    return ramp;
  });
}

export function createFilter(name: FilterName, g: Geometry = GEOMETRY): (line: Float32Array) => Float32Array {
  const { sourceDistance: D, detectors, pitch } = g;
  const n = 2 ** Math.ceil(Math.log2(2 * detectors));
  const response = filterResponse(name, n, pitch);
  return (line) => {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < detectors; i++) re[i] = (line[i] * D) / Math.hypot(D, detectorOffset(i, g));
    fft(re, im, false);
    for (let i = 0; i < n; i++) { re[i] *= response[i]; im[i] *= response[i]; }
    fft(re, im, true);
    return Float32Array.from(re.subarray(0, detectors));
  };
}

export function backproject(image: Float32Array, size: number, filtered: Float32Array, angle: number, views: number, g: Geometry = GEOMETRY): void {
  const { sourceDistance: D, detectors, pitch, fieldOfView } = g;
  const pixel = fieldOfView / size;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const weight = Math.PI / views;
  const middle = (detectors - 1) / 2;
  const limit = (fieldOfView / 2) ** 2;
  for (let j = 0; j < size; j++) {
    const y = (j + 0.5) * pixel - fieldOfView / 2;
    const half = Math.sqrt(Math.max(0, limit - y * y));
    const i0 = Math.ceil((fieldOfView / 2 - half) / pixel - 0.5);
    for (let i = i0; i < size - i0; i++) {
      const x = (i + 0.5) * pixel - fieldOfView / 2;
      const inverse = D / (D - x * s + y * c);
      const u = ((x * c + y * s) * inverse) / pitch + middle;
      const k = Math.floor(u);
      if (k < 0 || k >= detectors - 1) continue;
      const f = u - k;
      image[j * size + i] += weight * inverse * inverse * (filtered[k] + f * (filtered[k + 1] - filtered[k]));
    }
  }
}
