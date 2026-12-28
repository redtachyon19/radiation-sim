import { writeFileSync } from 'node:fs';
import { materialIndex } from '../../src/body/model/materials.ts';
import { SPECTRUM_6MV, waterAttenuation } from '../../src/therapy/model/beam.ts';
import { createTransport } from '../../src/therapy/model/montecarlo.ts';

const HISTORIES = 1_500_000;
const HARDENING_DEPTH = 8;
const EDGES = [0, 5, 12, 20, 30, 42, 56, 72, 90, 120, 180];
const POLAR = EDGES.length - 1;
const RADII = 400;
const RADIAL = 0.1;

const tally = Array.from({ length: POLAR }, () => new Float64Array(RADII + 1));
const water = materialIndex('water');
let deposited = 0;
const transport = createTransport({
  materialAt: (x, y, z) => (x * x + y * y + z * z > 1e4 ? -1 : water),
  deposit: (x, y, z, mev) => {
    const r = Math.hypot(x, y, z);
    const angle = r > 0 ? (Math.acos(z / r) * 180) / Math.PI : 0;
    let p = 0;
    while (p < POLAR - 1 && angle > EDGES[p + 1]) p++;
    tally[p][Math.min(RADII, Math.floor(r / RADIAL))] += mev;
    deposited += mev;
  },
  present: [water],
}, 7);

const { mev, number } = SPECTRUM_6MV;
const rate = mev.map((e, i) => number[i] * waterAttenuation(e) * Math.exp(-waterAttenuation(e) * HARDENING_DEPTH));
const sum = rate.reduce((a, b) => a + b, 0);
let used = 0;
mev.forEach((e, i) => {
  const n = Math.round((HISTORIES * rate[i]) / sum);
  for (let h = 0; h < n; h++) transport.photon(0, 0, 0, 0, 0, 1, e, true);
  used += n * e;
});

const cones = tally.map((bins, p) => {
  const total = bins.reduce((a, b) => a + b, 0);
  let left = total;
  const beyond = Array.from(bins, (e) => (left -= e) / total);
  const points = Array.from({ length: 300 }, (_, i) => ({ s: (i + 1) * RADIAL, f: beyond[i] }));
  let best = { error: Infinity, near: 1, far: 0.1, share: 1 };
  const tryFit = (near: number, far: number) => {
    let ab = 0;
    let bb = 0;
    for (const { s, f } of points) {
      const e2 = Math.exp(-far * s);
      const d = Math.exp(-near * s) - e2;
      ab += d * (f - e2);
      bb += d * d;
    }
    const share = Math.max(0, Math.min(1, ab / bb));
    let error = 0;
    for (const { s, f } of points) error += (share * Math.exp(-near * s) + (1 - share) * Math.exp(-far * s) - f) ** 2;
    if (error < best.error) best = { error, near, far, share };
  };
  for (let a = Math.log(0.4); a < Math.log(40); a += 0.08) for (let b = Math.log(0.02); b < a - 0.2; b += 0.08) tryFit(Math.exp(a), Math.exp(b));
  for (let round = 0, w = 0.08; round < 5; round++, w /= 3) {
    const [a, b] = [best.near, best.far];
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) tryFit(a * Math.exp((i * w) / 3), b * Math.exp((j * w) / 3));
  }
  const share = total / used;
  return {
    from: EDGES[p], to: EDGES[p + 1],
    near: +best.near.toPrecision(5), far: +best.far.toPrecision(5),
    nearEnergy: +(share * best.share).toPrecision(5), farEnergy: +(share * (1 - best.share)).toPrecision(5),
    fitError: +Math.sqrt(best.error / points.length).toPrecision(2),
  };
});
const out = { source: 'Fitted to this project\'s own Monte Carlo by scripts/therapy/kernel.ts', histories: HISTORIES, hardeningDepth: HARDENING_DEPTH, energyScored: +(deposited / used).toPrecision(5), cones };
writeFileSync(new URL('../../src/therapy/model/kernel.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
console.table(cones);
console.log('energy scored / energy released', out.energyScored);
