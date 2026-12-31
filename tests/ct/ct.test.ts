import { describe, expect, it } from 'vitest';
import { AIR, WATER, linearAttenuationKev, materialIndex } from '../../src/body/model/materials.ts';
import { OUTSIDE, cutLayer, titaniumSkeleton } from '../../src/body/model/anatomy.ts';
import { pelvis, woman } from '../../scripts/body/read.ts';
import { backproject, createFilter } from '../../src/ct/model/fbp.ts';
import { toHounsfield } from '../../src/ct/model/image.ts';
import { createIterative } from '../../src/ct/model/iterative.ts';
import { createScanner, photonsPerRay, viewAngle } from '../../src/ct/model/scanner.ts';
import { scanToEnd } from '../../src/ct/model/scan.ts';
import { GEOMETRY, PRESETS, WIDE, presetSettings } from '../../src/ct/model/settings.ts';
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

describe('titanium skeleton', () => {
  it.each([woman, pelvis])('spoils the scan of the $sex body, as metal does', { timeout: 60_000 }, (body) => {
    const settings = { ...presetSettings(PRESETS[0], body.sex), views: 180 };
    const [bone, metal] = [body, titaniumSkeleton(body)].map((a) => scanToEnd(a, settings));
    expect(metal.fewestPhotons).toBeLessThan(bone.fewestPhotons / 2);
    expect(metal.quality.softError).toBeGreaterThan(2 * bone.quality.softError);
    expect(metal.hounsfield.every(Number.isFinite)).toBe(true);
  });
});

describe('results of a scan', () => {
  const run = (change: object) => scanToEnd(woman, { ...presetSettings(PRESETS[0]), views: 180, ...change });
  const normal = run({});
  it('absorbs energy in step with the exposure, and gets grainier with less', { timeout: 30_000 }, () => {
    const low = run({ mas: 10 });
    expect(low.absorbed / normal.absorbed).toBeCloseTo(0.05, 6);
    // A twentieth of the photons gives the square root of 20 times the grain, and a little more from the electronics.
    expect(low.grain! / normal.grain!).toBeGreaterThan(4.3);
    expect(low.grain! / normal.grain!).toBeLessThan(5.5);
    expect(run({ noise: false }).grain).toBe(0);
  });
  it('averages every tissue close to its true value', () => {
    expect(normal.tissues.map((t) => t.name)).toEqual(expect.arrayContaining(['lung', 'fat', 'muscle', 'blood', 'spongiosa']));
    for (const t of normal.tissues.filter((x) => ['lung', 'fat', 'muscle', 'blood'].includes(x.name))) expect(Math.abs(t.measured - t.truth), t.name).toBeLessThan(25);
  });
  it('shows the beam getting harder on its way through', () => {
    const { before, after, meanAfter } = normal.beam;
    for (const shares of [before, after]) expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(meanAfter).toBeGreaterThan(normal.meanKev + 1);
  });
  it('finds the grain that noise really adds', () => {
    const exact = run({ noise: false });
    const inside = Array.from(normal.hounsfield.keys()).filter((k) => normal.truth.material[k] !== AIR);
    const added = Math.sqrt(inside.reduce((s, k) => s + (normal.hounsfield[k] - exact.hounsfield[k]) ** 2, 0) / inside.length);
    expect(normal.grain! / added).toBeGreaterThan(0.9);
    expect(normal.grain! / added).toBeLessThan(1.1);
  });
  it('is a visible blur without a filter', () => {
    const { hounsfield } = run({ filter: 'none' });
    const at = (x: number) => hounsfield[256 * 512 + 256 + x];
    expect(hounsfield.reduce((a, b) => Math.max(a, b))).toBeCloseTo(200, 0);
    expect(at(0)).toBeGreaterThan(at(240) + 200);
  });
  it('counts the photons at each detector', () => {
    const open = photonsPerRay(200, 180);
    expect(normal.counts).toHaveLength(GEOMETRY.detectors);
    expect(normal.counts[0] / open).toBeCloseTo(1, 2);
    expect(Math.min(...normal.counts)).toBeLessThan(open / 20);
  });
});

describe('scan with the arms down', () => {
  it('has room for them at every height', () => {
    for (let z = 66; z < 150; z += 2) {
      const l = cutLayer({ anatomy: woman, arms: true }, z);
      l.organ.forEach((o, v) => {
        if (o !== OUTSIDE && Math.hypot(l.x0 + ((v % l.nx) + 0.5) * l.d, l.y0 + (Math.floor(v / l.nx) + 0.5) * l.d) > WIDE.fieldOfView / 2) throw new Error(`outside the scanner at ${z}`);
      });
    }
    // Rays to the ends of the detector have to pass outside the image.
    const end = (WIDE.detectors * WIDE.pitch) / 2;
    expect((WIDE.sourceDistance * end) / Math.hypot(WIDE.sourceDistance, end)).toBeGreaterThan(WIDE.fieldOfView / 2);
  });
  it.each(['fbp', 'iterative'] as const)('shows them, and stays right about the rest: %s', { timeout: 60_000 }, (method) => {
    const settings = { ...presetSettings(PRESETS[0]), z: 100, views: 180, method, iterations: 4 };
    const [up, down] = [false, true].map((arms) => scanToEnd(woman, settings, arms));
    expect([up.geometry, down.geometry]).toEqual([GEOMETRY, WIDE]);
    // How much of the scan is body, more than 22 cm from the middle.
    const far = (r: typeof up) => r.hounsfield.filter((h, i) => h > -300 && Math.abs(((i % r.size) + 0.5) / r.size - 0.5) * r.geometry.fieldOfView > 22).length;
    expect(far(down)).toBeGreaterThan(200);
    expect(far(up)).toBeLessThan(far(down) / 10);
    expect(Math.abs(down.quality.softBias)).toBeLessThan(25);
  });
});
