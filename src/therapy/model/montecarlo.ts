import { AIR, ELECTRON_STOPPING_WATER, MATERIALS, interpolateMev, relativeElectronDensity } from '../../body/model/materials.ts';
import type { Volume } from '../../body/model/voxels.ts';
import { mulberry32 } from '../../shared/random.ts';
import { CELL, CELLS, MEAN_MEV, SPECTRUM_6MV, cellCenter, type Aperture, type BeamFrame } from './beam.ts';
import { NONELASTIC_LOCAL, NONELASTIC_PER_CM, SCATTER, SPOT_SIGMA, protonStoppingTable, type SpotPlan } from './proton.ts';

const ELECTRON_MASS = 0.510999;
const PROTON_MASS = 938.272;
const PHOTON_CUTOFF = 0.03;
const ELECTRON_CUTOFF = 0.2;
const BINS = 1200;
const LOW = 0.01;
const HIGH = 10;
const PER_BIN = Math.log(HIGH / LOW) / BINS;

const bin = (mev: number) => Math.max(0, Math.min(BINS - 1, Math.floor(Math.log(mev / LOW) / PER_BIN)));
const tabulate = (f: (mev: number) => number) => Float64Array.from({ length: BINS }, (_, i) => f(LOW * Math.exp((i + 0.5) * PER_BIN)));

const PHOTO = MATERIALS.map((m) => tabulate((e) => m.density * interpolateMev(m.photo, e)));
const COMPTON = MATERIALS.map((m) => tabulate((e) => m.density * interpolateMev(m.compton, e)));
const PAIR = MATERIALS.map((m) => tabulate((e) => m.density * interpolateMev(m.pair, e)));
const TOTAL = MATERIALS.map((_, m) => PHOTO[m].map((v, i) => v + COMPTON[m][i] + PAIR[m][i]));
const STOPPING = tabulate((e) => interpolateMev(ELECTRON_STOPPING_WATER, e));
const SCATTER_DENSITY = MATERIALS.map((m) => m.density / m.radiationLength);

export interface World {
  materialAt: (x: number, y: number, z: number) => number;
  deposit: (x: number, y: number, z: number, mev: number) => void;
  present: number[];
}

export interface Transport {
  photon: (x: number, y: number, z: number, u: number, v: number, w: number, mev: number, forced?: boolean) => void;
  proton: (x: number, y: number, z: number, u: number, v: number, w: number, mev: number) => void;
  random: () => number;
  normal: () => number;
}

export function scatteredPhoton(mev: number, random: () => number): { energy: number; cosine: number } {
  const k = mev / ELECTRON_MASS;
  const low = 1 / (1 + 2 * k);
  const a1 = -Math.log(low);
  const a2 = 0.5 * (1 - low * low);
  for (;;) {
    const e = random() < a1 / (a1 + a2) ? Math.exp(-a1 * random()) : Math.sqrt(low * low + (1 - low * low) * random());
    const t = (1 - e) / (k * e);
    const sin2 = t * (2 - t);
    if (random() <= 1 - (e * sin2) / (1 + e * e)) return { energy: e * mev, cosine: 1 - t };
  }
}

export function createTransport(world: World, seed: number): Transport {
  const random = mulberry32(seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const majorant = tabulate((e) => Math.max(...world.present.map((m) => TOTAL[m][bin(e)])));
  const stack: number[] = [];
  const dir = [0, 0, 0];

  const turn = (u: number, v: number, w: number, cosine: number, phi: number): void => {
    const sine = Math.sqrt(Math.max(0, 1 - cosine * cosine));
    const p = Math.sqrt(1 - w * w);
    const [cp, sp] = [Math.cos(phi), Math.sin(phi)];
    if (p < 1e-6) {
      dir[0] = sine * cp; dir[1] = sine * sp; dir[2] = w * cosine;
    } else {
      dir[0] = u * cosine + (sine * (u * w * cp - v * sp)) / p;
      dir[1] = v * cosine + (sine * (v * w * cp + u * sp)) / p;
      dir[2] = w * cosine - sine * p * cp;
    }
    const n = Math.hypot(dir[0], dir[1], dir[2]);
    dir[0] /= n; dir[1] /= n; dir[2] /= n;
  };

  const electron = (x: number, y: number, z: number, u: number, v: number, w: number, start: number): void => {
    let mev = start;
    while (mev > ELECTRON_CUTOFF) {
      const m = world.materialAt(x, y, z);
      if (m < 0) return;
      const loss = STOPPING[bin(mev)] * relativeElectronDensity[m];
      const step = Math.min(0.2, (0.12 * mev) / loss);
      const lost = Math.min(mev, loss * step);
      world.deposit(x + 0.5 * step * u, y + 0.5 * step * v, z + 0.5 * step * w, lost);
      x += step * u; y += step * v; z += step * w;
      const pv = (mev * (mev + 2 * ELECTRON_MASS)) / (mev + ELECTRON_MASS);
      const thickness = step * SCATTER_DENSITY[m];
      const theta = (13.6 / pv) * Math.sqrt(thickness) * Math.max(0.3, 1 + 0.038 * Math.log(thickness));
      const angle = Math.min(Math.PI, theta * Math.sqrt(-2 * Math.log(1 - random())));
      turn(u, v, w, Math.cos(angle), 2 * Math.PI * random());
      [u, v, w] = dir;
      mev -= lost;
    }
    world.deposit(x, y, z, mev);
  };

  const interact = (x: number, y: number, z: number, u: number, v: number, w: number, mev: number, m: number): void => {
    const b = bin(mev);
    const pick = random() * TOTAL[m][b];
    if (pick < COMPTON[m][b]) {
      const { energy, cosine } = scatteredPhoton(mev, random);
      const phi = 2 * Math.PI * random();
      turn(u, v, w, cosine, phi);
      if (energy > PHOTON_CUTOFF) stack.push(x, y, z, dir[0], dir[1], dir[2], energy);
      else world.deposit(x, y, z, energy);
      const kinetic = mev - energy;
      const momentum = Math.sqrt(kinetic * (kinetic + 2 * ELECTRON_MASS));
      turn(u, v, w, Math.max(-1, Math.min(1, (mev - energy * cosine) / momentum)), phi + Math.PI);
      electron(x, y, z, dir[0], dir[1], dir[2], kinetic);
    } else if (pick < COMPTON[m][b] + PHOTO[m][b]) {
      electron(x, y, z, u, v, w, mev);
    } else {
      const kinetic = mev - 2 * ELECTRON_MASS;
      const share = random();
      electron(x, y, z, u, v, w, kinetic * share);
      electron(x, y, z, u, v, w, kinetic * (1 - share));
      const cosine = 2 * random() - 1;
      const sine = Math.sqrt(1 - cosine * cosine);
      const phi = 2 * Math.PI * random();
      const [a, c] = [sine * Math.cos(phi), sine * Math.sin(phi)];
      stack.push(x, y, z, a, c, cosine, ELECTRON_MASS, x, y, z, -a, -c, -cosine, ELECTRON_MASS);
    }
  };

  const photon: Transport['photon'] = (x0, y0, z0, u0, v0, w0, e0, forced) => {
    if (forced) interact(x0, y0, z0, u0, v0, w0, e0, world.materialAt(x0, y0, z0));
    else stack.push(x0, y0, z0, u0, v0, w0, e0);
    while (stack.length) {
      const mev = stack.pop()!;
      const w = stack.pop()!;
      const v = stack.pop()!;
      const u = stack.pop()!;
      let z = stack.pop()!;
      let y = stack.pop()!;
      let x = stack.pop()!;
      const b = bin(mev);
      const top = majorant[b];
      for (;;) {
        const step = -Math.log(1 - random()) / top;
        x += step * u; y += step * v; z += step * w;
        const m = world.materialAt(x, y, z);
        if (m < 0) break;
        if (random() * top < TOTAL[m][b]) {
          interact(x, y, z, u, v, w, mev, m);
          break;
        }
      }
    }
  };

  const protonTable = protonStoppingTable();
  const proton: Transport['proton'] = (x, y, z, u, v, w, start) => {
    let mev = start;
    const step = 0.1;
    for (;;) {
      const m = world.materialAt(x, y, z);
      if (m < 0) return;
      const { density, electronsPerGram } = MATERIALS[m];
      const first = protonTable.perCm(m, mev) * step;
      const loss = first < mev ? protonTable.perCm(m, mev - first / 2) * step : first;
      if (mev <= 2 || loss >= mev) { world.deposit(x, y, z, mev); return; }
      const beta2 = (mev * (mev + 2 * PROTON_MASS)) / (mev + PROTON_MASS) ** 2;
      const spread = Math.sqrt((0.1569 * electronsPerGram * density * step * (1 - beta2 / 2)) / (1 - beta2));
      const lost = Math.max(0, Math.min(mev, loss + normal() * Math.min(spread, loss / 2)));
      world.deposit(x + 0.5 * step * u, y + 0.5 * step * v, z + 0.5 * step * w, lost);
      x += step * u; y += step * v; z += step * w;
      mev -= lost;
      if (random() < NONELASTIC_PER_CM * density * step) { world.deposit(x, y, z, NONELASTIC_LOCAL * mev); return; }
      const pv = (mev * (mev + 2 * PROTON_MASS)) / (mev + PROTON_MASS);
      const theta = (SCATTER / pv) * Math.sqrt(step * SCATTER_DENSITY[m]);
      turn(u, v, w, Math.cos(theta * Math.sqrt(-2 * Math.log(1 - random()))), 2 * Math.PI * random());
      [u, v, w] = dir;
    }
  };
  return { photon, proton, random, normal };
}



function voxelWorld(volume: Volume, tally: Float64Array): World {
  const { grid: { nx, ny, nz, d, x0, y0, z0 }, material } = volume;
  const find = (x: number, y: number, z: number): number => {
    const i = Math.floor((x - x0) / d);
    const j = Math.floor((y - y0) / d);
    const k = Math.floor((z - z0) / d);
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : i + nx * (j + ny * k);
  };
  return {
    materialAt: (x, y, z) => { const v = find(x, y, z); return v < 0 ? -1 : material[v]; },
    deposit: (x, y, z, mev) => { const v = find(x, y, z); if (v >= 0) tally[v] += mev; },
    present: [...new Set(material)],
  };
}

function entry(volume: Volume, p: number[], q: number[]): number {
  const { nx, ny, nz, d, x0, y0, z0 } = volume.grid;
  let near = 0;
  let far = Infinity;
  [[x0, x0 + nx * d], [y0, y0 + ny * d], [z0, z0 + nz * d]].forEach(([lo, hi], i) => {
    const [a, b] = [(lo - p[i]) / q[i], (hi - p[i]) / q[i]];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  });
  return near < far ? near + 1e-6 : -1;
}

function toDose(volume: Volume, tally: Float64Array, scale: number): Float32Array {
  const cell = volume.grid.d ** 3;
  const inverse = MATERIALS.map((m, i) => (i === AIR ? 0 : scale / (m.density * cell)));
  return Float32Array.from(tally, (e, v) => e * inverse[volume.material[v]]);
}

export function photonMonteCarlo(volume: Volume, frame: BeamFrame, aperture: Aperture, histories: number, seed: number): Float32Array {
  const tally = new Float64Array(volume.material.length);
  const t = createTransport(voxelWorld(volume, tally), seed);
  const open = [...aperture.open.keys()].filter((i) => aperture.open[i]);
  const { mev, number } = SPECTRUM_6MV;
  const total = number.reduce((a, b) => a + b, 0);
  let sum = 0;
  const cumulative = number.map((n) => (sum += n / total));
  for (let h = 0; h < histories; h++) {
    const cell = open[Math.floor(t.random() * open.length)];
    const u = cellCenter(cell % CELLS) + (t.random() - 0.5) * CELL + 0.2 * t.normal();
    const v = cellCenter(Math.floor(cell / CELLS)) + (t.random() - 0.5) * CELL + 0.2 * t.normal();
    const q = [0, 1, 2].map((i) => frame.axis[i] * frame.distance + frame.side[i] * u + (i === 2 ? v : 0));
    const n = Math.hypot(...q);
    q.forEach((x, i) => { q[i] = x / n; });
    const s = entry(volume, frame.source, q);
    if (s < 0) continue;
    const r = t.random();
    const e = mev[Math.max(0, cumulative.findIndex((c) => r <= c))];
    t.photon(frame.source[0] + s * q[0], frame.source[1] + s * q[1], frame.source[2] + s * q[2], q[0], q[1], q[2], e);
  }
  return toDose(volume, tally, aperture.area / (MEAN_MEV * histories));
}

export function protonMonteCarlo(volume: Volume, frame: BeamFrame, plan: SpotPlan, histories: number, seed: number): Float32Array {
  const tally = new Float64Array(volume.material.length);
  const t = createTransport(voxelWorld(volume, tally), seed);
  const choices = plan.spots.flatMap((s) => s.layers.map((l) => ({ u: s.u, v: s.v, mev: l.mev, spread: l.mevSpread, weight: l.weight })));
  let total = 0;
  const cumulative = Float64Array.from(choices, (c) => (total += c.weight));
  for (let h = 0; h < histories; h++) {
    const r = t.random() * total;
    let [lo, hi] = [0, choices.length - 1];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] < r) lo = mid + 1; else hi = mid;
    }
    const c = choices[lo];
    const u = c.u + SPOT_SIGMA * t.normal();
    const v = c.v + SPOT_SIGMA * t.normal();
    const q = [0, 1, 2].map((i) => frame.axis[i] * frame.distance + frame.side[i] * u + (i === 2 ? v : 0));
    const n = Math.hypot(...q);
    q.forEach((x, i) => { q[i] = x / n; });
    const s = entry(volume, frame.source, q);
    if (s < 0) continue;
    t.proton(frame.source[0] + s * q[0], frame.source[1] + s * q[1], frame.source[2] + s * q[2], q[0], q[1], q[2], c.mev + c.spread * t.normal());
  }
  return toDose(volume, tally, (total * plan.spacing ** 2) / histories);
}
