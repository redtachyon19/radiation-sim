import { AIR, MATERIALS, materialIndex, type MaterialName } from './materials.ts';
import { organIndex, type OrganId } from './organs.ts';

export type Sex = 'male' | 'female';
export const SEXES = [['female', 'Female', '♀\uFE0E'], ['male', 'Male pelvis', '♂\uFE0E']] as const;
export type TumorSite = 'brain' | 'lung' | 'breast';
type Point = readonly [number, number, number];

export interface Anatomy {
  sex: Sex;
  nx: number; ny: number; nz: number; d: number; dz: number; x0: number; y0: number; z0: number;
  organ: Uint8Array; material: Uint8Array; arm: Uint8Array; runs: Uint8Array; offsets: number[];
}

export interface Patient { anatomy: Anatomy; tumor?: TumorSite | null; arms?: boolean }

export interface Layer { nx: number; ny: number; d: number; x0: number; y0: number; organ: Uint8Array; material: Uint8Array }

export const OUTSIDE = 255;
export const HALF_WIDTH = 35;
/** The lowest and highest point of each body, in cm above the soles. Only the pelvis of the man is kept. It is cut out by scripts/body/pelvis.py. */
export const EXTENT: Record<Sex, readonly [number, number]> = { female: [0, 178.4], male: [70, 109] };

interface Tumor { center: Point; radii: Point }
export const TUMORS: Record<Sex, Partial<Record<TumorSite, Tumor>>> = {
  male: {},
  female: {
    lung: { center: [-6.7, 5.3, 139.1], radii: [1.6, 1.5, 1.7] },
    brain: { center: [2.2, -5.7, 172.6], radii: [1.5, 1.7, 1.5] },
    breast: { center: [9.1, -12.2, 132.4], radii: [1.2, 1.2, 1.2] },
  },
};
export function tumorOf(sex: Sex, site: TumorSite): Tumor {
  const tumor = TUMORS[sex][site];
  if (!tumor) throw new Error(`No ${site} tumor in the ${sex} body`);
  return tumor;
}

export function readAnatomy(buffer: ArrayBuffer, sex: Sex): Anatomy {
  const size = new DataView(buffer).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))) as {
    size: Point; step: Point; origin: Point; labels: [OrganId | null, MaterialName, number][]; offsets: number[];
  };
  const [[nx, ny, nz], [d, , dz], [x0, y0, z0]] = [h.size, h.step, h.origin];
  return {
    sex, nx, ny, nz, d, dz, x0, y0, z0, offsets: h.offsets, runs: new Uint8Array(buffer, 4 + size),
    organ: Uint8Array.from(h.labels, ([o]) => (o ? organIndex(o) : OUTSIDE)),
    material: Uint8Array.from(h.labels, ([, m]) => materialIndex(m)),
    arm: Uint8Array.from(h.labels, ([, , a]) => a),
  };
}

/** The same body with every bone made of solid titanium. Discs and cartilage stay as they are. */
export function titaniumSkeleton(a: Anatomy): Anatomy {
  const bone = (['bone', 'spongiosa', 'marrow'] as const).map(materialIndex);
  return { ...a, material: a.material.map((m) => (bone.includes(m) ? materialIndex('titanium') : m)) };
}

function eachRun(a: Anatomy, k: number, visit: (label: number, from: number, to: number) => void): void {
  let at = 0;
  for (let p = a.offsets[k]; p < a.offsets[k + 1];) {
    const label = a.runs[p++];
    let [length, shift, byte] = [0, 0, 0];
    do { byte = a.runs[p++]; length |= (byte & 127) << shift; shift += 7; } while (byte & 128);
    visit(label, at, at + length);
    at += length;
  }
}

export function forNear(l: Layer, x: number, y: number, reach: number, visit: (v: number, x: number, y: number) => void): void {
  const [i0, i1] = [x - reach, x + reach].map((q) => Math.max(0, Math.min(l.nx - 1, Math.floor((q - l.x0) / l.d))));
  const [j0, j1] = [y - reach, y + reach].map((q) => Math.max(0, Math.min(l.ny - 1, Math.floor((q - l.y0) / l.d))));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) visit(j * l.nx + i, l.x0 + (i + 0.5) * l.d, l.y0 + (j + 0.5) * l.d);
}

function addTumor(l: Layer, z: number, { center: c, radii: r }: Tumor): void {
  if (Math.abs(z - c[2]) >= r[2]) return;
  forNear(l, c[0], c[1], Math.max(...r), (v, x, y) => {
    if (((x - c[0]) / r[0]) ** 2 + ((y - c[1]) / r[1]) ** 2 + ((z - c[2]) / r[2]) ** 2 > 1) return;
    l.organ[v] = organIndex('tumor');
    l.material[v] = materialIndex('soft');
  });
}

export function cutLayer({ anatomy: a, tumor, arms }: Patient, z: number): Layer {
  const organ = new Uint8Array(a.nx * a.ny).fill(OUTSIDE);
  const material = new Uint8Array(a.nx * a.ny).fill(AIR);
  const layer = { nx: a.nx, ny: a.ny, d: a.d, x0: a.x0, y0: a.y0, organ, material };
  const k = Math.floor((z - a.z0) / a.dz);
  if (k < 0 || k >= a.nz) return layer;
  eachRun(a, k, (label, from, to) => {
    if (a.organ[label] === OUTSIDE || (a.arm[label] && !arms)) return;
    organ.fill(a.organ[label], from, to);
    material.fill(a.material[label], from, to);
  });
  if (tumor) addTumor(layer, z, tumorOf(a.sex, tumor));
  return layer;
}

export interface Contents { volume: Float64Array; mass: Float64Array }

export function measure(a: Anatomy): Contents {
  const cells = new Float64Array(a.organ.length);
  for (let k = 0; k < a.nz; k++) eachRun(a, k, (label, from, to) => { cells[label] += to - from; });
  const volume = new Float64Array(256);
  const mass = new Float64Array(256);
  cells.forEach((n, label) => {
    if (a.organ[label] === OUTSIDE) return;
    const size = n * a.d * a.d * a.dz;
    volume[a.organ[label]] += size;
    mass[a.organ[label]] += size * MATERIALS[a.material[label]].density;
  });
  return { volume, mass };
}
