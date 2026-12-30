import { describe, expect, it } from 'vitest';
import { WATER, linearAttenuationKev, materialIndex } from '../../src/body/model/materials.ts';
import { pelvis, woman } from '../../scripts/body/read.ts';
import { backproject, createFilter } from '../../src/ct/model/fbp.ts';
import { toHounsfield } from '../../src/ct/model/image.ts';
import { createIterative } from '../../src/ct/model/iterative.ts';
import { createScanner, viewAngle } from '../../src/ct/model/scanner.ts';
import { buildSpectrum, singleEnergy, waterCorrector } from '../../src/ct/model/spectrum.ts';
import { bodySlice, discSlice, type Slice } from '../../src/ct/model/trace.ts';

const disc = (r: number) => discSlice(r, materialIndex('water'));
const quiet = { mas: 200, noise: false, waterCorrection: false };

function scan(slice: Slice, views: number) {
  const measure = createScanner(slice, singleEnergy(65), { ...quiet, views });
  return Array.from({ length: views }, (_, v) => measure(v).line);
}

function reconstruct(rows: Float32Array[], size: number, name: 'hann' | 'none') {
  const image = new Float32Array(size * size);
  const filter = createFilter(name);
  rows.forEach((r, v) => backproject(image, size, filter(r), viewAngle(v, rows.length), rows.length));
  return toHounsfield(image, 65);
}

describe('ray tracing', () => {
  it.each([[pelvis, null, 90.8], [woman, 'lung', 139.1]] as const)('agrees with small steps through the $0.sex body', (body, tumor, z) => {
    const slice = bodySlice({ anatomy: body, tumor }, z);
    for (const [ox, oy, angle] of [[-40, 1, 0.05], [-30, -20, 0.7], [3, -40, 1.5], [30, 2, Math.PI], [2, 40, -Math.PI / 2]]) {
      const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
      const exact = slice.trace(ox, oy, dx, dy).slice();
      const stepped = new Float64Array(exact.length);
      const h = 0.002;
      for (let t = h / 2; t < 90; t += h) stepped[slice.materialAt(ox + t * dx, oy + t * dy)] += h;
      for (let m = 1; m < exact.length; m++) expect(Math.abs(exact[m] - stepped[m])).toBeLessThan(0.03);
    }
  });
});

describe('spectrum', () => {
  it('hardens as it passes through water', () => {
    const s = buildSpectrum(120);
    expect(s.meanKev).toBeGreaterThan(50);
    expect(s.effectiveKev).toBeGreaterThan(s.meanKev);
    expect(buildSpectrum(80).effectiveKev).toBeLessThan(s.effectiveKev);
  });
  it('correction turns water back into a straight line', () => {
    const s = buildSpectrum(120);
    const correct = waterCorrector(s);
    const measured = -Math.log(s.weight.reduce((t, w, i) => t + w * Math.exp(-linearAttenuationKev(WATER, s.kev[i]) * 25), 0));
    expect(correct(measured)).toBeCloseTo(25 * linearAttenuationKev(WATER, s.effectiveKev), 3);
  });
});

describe('reconstruction', () => {
  const rows = scan(disc(12), 360);
  it('gives water zero and air minus one thousand', () => {
    const image = reconstruct(rows, 128, 'hann');
    expect(Math.abs(image[64 * 128 + 64])).toBeLessThan(2);
    expect(Math.abs(image[64 * 128 + 70])).toBeLessThan(2);
    const air = Array.from(image).filter((_, k) => { const r = 0.36 * Math.hypot((k % 128) - 63.5, Math.floor(k / 128) - 63.5); return r > 14 && r < 21; });
    expect(Math.abs(air.reduce((a, b) => a + b, 0) / air.length + 1000)).toBeLessThan(3);
  });
  it('is blurred when the filter is skipped', () => {
    const image = reconstruct(rows, 128, 'none');
    expect(image[64 * 128 + 24] + 1000).toBeGreaterThan(100);
  });
  it('gets closer to the measurements every round when solved iteratively', () => {
    const solver = createIterative(scan(disc(12), 48), 64, 0);
    const errors = [1, 2, 3, 4, 5].map(() => solver.iterate());
    for (let i = 1; i < errors.length; i++) expect(errors[i]).toBeLessThan(errors[i - 1]);
    expect(errors[4]).toBeLessThan(errors[0] / 5);
  });
  it('is repeatable, noise included', () => {
    const run = () => createScanner(disc(12), buildSpectrum(100), { ...quiet, noise: true, views: 10 })(3).line;
    expect(run()).toEqual(run());
  });
});
