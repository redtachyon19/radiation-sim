import { writeFileSync } from 'node:fs';
import { WATER, linearAttenuationKev, materialIndex } from '../../src/body/model/materials.ts';
import { buildBody } from '../../src/body/model/phantom.ts';
import { ellipsoid } from '../../src/body/model/shapes.ts';
import { backproject, createFilter } from '../../src/ct/model/fbp.ts';
import { createIterative } from '../../src/ct/model/iterative.ts';
import { measureQuality, toHounsfield, trueImage } from '../../src/ct/model/image.ts';
import { SUB_RAYS, createScanner, viewAngle } from '../../src/ct/model/scanner.ts';
import { scanToEnd } from '../../src/ct/model/scan.ts';
import { DEFAULT_SCAN, GEOMETRY, PRESETS, presetSettings } from '../../src/ct/model/settings.ts';
import { buildSpectrum, singleEnergy, type Spectrum } from '../../src/ct/model/spectrum.ts';
import { sliceShapes, type SliceShape } from '../../src/ct/model/trace.ts';

const round = (x: number, n = 3) => +x.toPrecision(n);
const disc = (radius: number, x = 0, y = 0): SliceShape[] => [{ section: ellipsoid([x, y, 0], [radius, radius, radius]).section(0)!, material: materialIndex('water') }];

function reconstruct(slice: SliceShape[], spectrum: Spectrum, views: number, size: number, waterCorrection: boolean, mas = 0) {
  const scan = createScanner(slice, spectrum, { views, mas: mas || 200, noise: mas > 0, waterCorrection });
  const filter = createFilter('hann');
  const image = new Float32Array(size * size);
  const rows = Array.from({ length: views }, (_, v) => scan(v).line);
  rows.forEach((line, v) => backproject(image, size, filter(line), viewAngle(v, views), views));
  return { hounsfield: toHounsfield(image, spectrum.effectiveKev), rows };
}

function ring(image: Float32Array, size: number, from: number, to: number) {
  const pixel = GEOMETRY.fieldOfView / size;
  let [n, sum, squares] = [0, 0, 0];
  image.forEach((v, k) => {
    const r = Math.hypot((k % size) + 0.5 - size / 2, Math.floor(k / size) + 0.5 - size / 2) * pixel;
    if (r >= from && r < to) { n++; sum += v; squares += v * v; }
  });
  const mean = sum / n;
  return { mean, deviation: Math.sqrt(squares / n - mean * mean) };
}

const mono = singleEnergy(65);
const mu = linearAttenuationKev(WATER, 65);
const off = createScanner(disc(8, 5, -3), mono, { views: 90, mas: 200, noise: false, waterCorrection: false });
let worst = 0;
for (let v = 0; v < 90; v++) {
  const t = viewAngle(v, 90);
  const { line } = off(v);
  for (let i = 0; i < GEOMETRY.detectors; i++) {
    let fraction = 0;
    for (const shift of SUB_RAYS) {
      const u = (i - (GEOMETRY.detectors - 1) / 2 + shift) * GEOMETRY.pitch;
      const n = Math.hypot(u, GEOMETRY.sourceDistance);
      const [dx, dy] = [(u * Math.cos(t) - GEOMETRY.sourceDistance * Math.sin(t)) / n, (u * Math.sin(t) + GEOMETRY.sourceDistance * Math.cos(t)) / n];
      const [px, py] = [5 - GEOMETRY.sourceDistance * Math.sin(t), -3 + GEOMETRY.sourceDistance * Math.cos(t)];
      const distance = Math.abs(px * dy - py * dx);
      fraction += Math.exp(distance < 8 ? -2 * mu * Math.sqrt(64 - distance * distance) : 0) / SUB_RAYS.length;
    }
    worst = Math.max(worst, Math.abs(-Math.log(fraction) - line[i]));
  }
}

const single = reconstruct(disc(15), mono, 720, 256, false).hounsfield;
const water = ring(single, 256, 0, 13);
const air = ring(single, 256, 17, 22);
const poly = buildSpectrum(120);
const cupping = [false, true].map((c) => {
  const { hounsfield } = reconstruct(disc(15), poly, 720, 256, c);
  return round(ring(hounsfield, 256, 12, 13.5).mean - ring(hounsfield, 256, 0, 3).mean);
});
const noise = [50, 200, 800].map((mas) => ({ mas, noiseHu: round(ring(reconstruct(disc(10), poly, 720, 512, true, mas).hounsfield, 512, 0, 6).deviation) }));

const consistent = reconstruct(disc(15), mono, 60, 128, false).rows;
const solver = createIterative(consistent, 128, 0);
const residuals = Array.from({ length: 10 }, () => round(solver.iterate()));
const sparse = PRESETS.filter((p) => p.id.startsWith('few')).map((p) => ({ name: p.name, softErrorHu: round(scanToEnd(presetSettings(p)).quality.softError) }));
const chest = sliceShapes(buildBody('lung'), DEFAULT_SCAN.z);
const oneEnergy = measureQuality(reconstruct(chest, mono, 720, 512, false).hounsfield, trueImage(chest, 512, 65), 512);
const clean = scanToEnd({ ...DEFAULT_SCAN, noise: false }).quality;

const out = {
  projectionWorstError: worst, water: { meanHu: round(water.mean), deviationHu: round(water.deviation), airMeanHu: round(air.mean, 5) },
  cupping: { uncorrectedHu: cupping[0], correctedHu: cupping[1] }, noise, residuals, sparse,
  chestWithoutNoise: { errorHu: round(clean.softError), biasHu: round(clean.softBias), oneEnergyErrorHu: round(oneEnergy.softError) },
};
writeFileSync(new URL('../../results/ct.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify(out, null, 1));
