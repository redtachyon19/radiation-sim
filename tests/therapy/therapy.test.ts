import { describe, expect, it } from 'vitest';
import { pelvis, woman } from '../../scripts/body/read.ts';
import { titaniumSkeleton } from '../../src/body/model/anatomy.ts';
import { WATER, materialIndex } from '../../src/body/model/materials.ts';
import { mulberry32 } from '../../src/shared/random.ts';
import { SPECTRUM_6MV, beamFrame, squareAperture, waterAttenuation } from '../../src/therapy/model/beam.ts';
import { CASES, buildPatient } from '../../src/therapy/model/cases.ts';
import { LIMITS, checkLimit, coverage } from '../../src/therapy/model/limits.ts';
import { ORGAN_IDS, organIndex } from '../../src/body/model/organs.ts';
import { voxelize } from '../../src/body/model/voxels.ts';
import { planFor } from '../../src/therapy/model/presets.ts';
import { createTransport, scatteredPhoton } from '../../src/therapy/model/montecarlo.ts';
import { DEFAULT_MARGIN, beamFactors, combine, compareDoses, fastDose, meanOver, monteCarloDose, prepareBeam, summarize } from '../../src/therapy/model/plan.ts';
import { releasedEnergy, transportRays } from '../../src/therapy/model/photon.ts';
import { braggCurve, energyFromRange, massStopping, rangeFromEnergy, spreadPeak } from '../../src/therapy/model/proton.ts';
import pstar from './fixtures/pstar_water.json' with { type: 'json' };

const water = materialIndex('water');
const tank = buildPatient(woman, 'water', 0.6);

describe('photon physics', () => {
  it('scatters photons with the Klein–Nishina average energy', () => {
    const random = mulberry32(3);
    for (const mev of [0.1, 1, 5]) {
      const k = mev / 0.510999;
      let [top, bottom] = [0, 0];
      for (let i = 0; i < 20000; i++) {
        const c = -1 + (i + 0.5) / 10000;
        const p = 1 / (1 + k * (1 - c));
        const w = p * p * (p + 1 / p - 1 + c * c);
        top += w * p; bottom += w;
      }
      let sum = 0;
      const n = 60000;
      for (let i = 0; i < n; i++) sum += scatteredPhoton(mev, random).energy / mev;
      expect(sum / n).toBeCloseTo(top / bottom, 2);
    }
  });
  it('sends unscattered photons through water at the exponential rate', () => {
    let untouched = 0;
    let first = false;
    const t = createTransport({
      materialAt: (_x, _y, z) => (z > 10 || z < 0 ? -1 : water), deposit: () => { first = true; }, present: [water],
    }, 5);
    const n = 30000;
    for (let i = 0; i < n; i++) { first = false; t.photon(0, 0, 0, 0, 0, 1, 2); if (!first) untouched++; }
    expect(untouched / n).toBeCloseTo(Math.exp(-10 * waterAttenuation(2)), 1.8);
  });
  it('keeps every bit of energy when nothing can escape', () => {
    let kept = 0;
    const t = createTransport({ materialAt: () => water, deposit: (_x, _y, _z, e) => { kept += e; }, present: [water] }, 9);
    for (let i = 0; i < 300; i++) t.photon(0, 0, 0, 0, 0, 1, 6);
    expect(kept / 1800).toBeCloseTo(1, 6);
  });
  it('the fast engine never deposits more than the beam released', () => {
    const frame = beamFrame(30, [0, 0, 0], 100);
    const aperture = squareAperture(6);
    const cell = tank.volume.grid.d ** 3;
    const released = releasedEnergy(tank.volume, frame, aperture).reduce((a, b) => a + b, 0) * cell;
    const deposited = fastDose(tank.volume, { frame, aperture, spots: null }).reduce((a, b) => a + b, 0) * cell;
    expect(deposited / released).toBeGreaterThan(0.6);
    expect(deposited / released).toBeLessThan(1);
    const shares = transportRays(frame).reduce((s, r) => s + r.nearEnergy + r.farEnergy, 0);
    expect(shares).toBeCloseTo(0.99, 1);
  });
  it('uses a spectrum that ends at 6 MeV', () => expect(Math.max(...SPECTRUM_6MV.mev)).toBe(6));
});

describe('proton physics', () => {
  it('matches NIST stopping powers and ranges in water', () => {
    pstar.mev.forEach((e, i) => {
      if (e < 10) return;
      expect(massStopping(WATER, e) / pstar.stopping[i]).toBeCloseTo(1, 1.8);
      expect(rangeFromEnergy(e) / pstar.range[i]).toBeCloseTo(1, 1.7);
    });
  });
  it('turns range back into energy', () => {
    for (const e of [40, 120, 220]) expect(energyFromRange(rangeFromEnergy(e))).toBeCloseTo(e, 1);
  });
  it('peaks at the end of the range', () => {
    const curve = braggCurve(15);
    const peak = curve.indexOf(Math.max(...curve)) * 0.1;
    expect(peak).toBeGreaterThan(14.3);
    expect(peak).toBeLessThan(15.1);
    expect(curve[Math.round(peak * 10)] / curve[0]).toBeGreaterThan(3);
  });
  it('stacks peaks into a flat plateau', () => {
    const { curve } = spreadPeak(10, 15);
    const plateau = Array.from(curve.slice(104, 146));
    expect(Math.max(...plateau) / Math.min(...plateau)).toBeLessThan(1.08);
  });
});

describe('treatment plans', () => {
  it.each([woman, pelvis].flatMap((a) => CASES[a.sex].flatMap((c) => (['photon', 'proton'] as const).map((m) => [a.sex, c.id, m] as const))))('%s %s with %ss reaches the prescription', (sex, id, modality) => {
    const p = buildPatient(sex === 'male' ? pelvis : woman, id, 0.6);
    const beams = p.case.beams[modality];
    const doses = beams.map((b) => fastDose(p.volume, prepareBeam(p, modality, b.angle, DEFAULT_MARGIN[modality])));
    const dose = combine(doses, beamFactors(p, doses, beams, p.case.prescription), p.volume.material.length);
    expect(meanOver(dose, p.target) / p.case.prescription).toBeCloseTo(1, 5);
    const [target, ...others] = summarize(p, dose, p.case.prescription);
    expect(target.low / p.case.prescription).toBeGreaterThan(0.8);
    for (const o of others) expect(o.mean).toBeLessThan(target.mean);
    expect(dose.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
  });
  it('fast and Monte Carlo engines agree in absolute dose', () => {
    for (const [modality, histories] of [['photon', 150000], ['proton', 15000]] as const) {
      const b = prepareBeam(tank, modality, 0, 0.5);
      const ratio = meanOver(fastDose(tank.volume, b), tank.target) / meanOver(monteCarloDose(tank.volume, b, histories, 2), tank.target);
      expect(ratio).toBeCloseTo(1, 1.2);
    }
  });
  it('the agreement test tells equal doses from different ones', () => {
    const b = prepareBeam(tank, 'photon', 0, 0.5);
    const dose = fastDose(tank.volume, b);
    const top = meanOver(dose, tank.target);
    expect(compareDoses(tank.volume, dose, dose, top).passing).toBe(100);
    expect(compareDoses(tank.volume, dose, dose.map((v) => 1.2 * v), top).passing).toBeLessThan(60);
  });
});

describe('presets', () => {
  const lows = (body: typeof pelvis, id: string) => {
    const p = buildPatient(body, 'prostate', 0.6);
    const plan = planFor(p.case, id);
    return Object.fromEntries((['photon', 'proton'] as const).map((m) => {
      const doses = plan.beams[m].map((b) => fastDose(p.volume, prepareBeam(p, m, b.angle, plan.margins[m])));
      const dose = combine(doses, beamFactors(p, doses, plan.beams[m], p.case.prescription), p.volume.material.length);
      expect(dose.every(Number.isFinite), `${id} ${m}`).toBe(true);
      const [target, , , femurs] = summarize(p, dose, p.case.prescription);
      return [m, { low: target.low, femurs: femurs.high }];
    }));
  };
  const standard = lows(pelvis, 'standard');
  it('without a margin the edge of the target gets too little', () => {
    const none = lows(pelvis, 'no-margin');
    for (const m of ['photon', 'proton'] as const) expect(none[m].low).toBeLessThan(standard[m].low - 5);
  });
  it('a single photon beam burdens the hip it goes through', () => {
    expect(lows(pelvis, 'one-beam').photon.femurs).toBeGreaterThan(1.5 * standard.photon.femurs);
  });
  it('metal hips shade the target, for photons and protons', () => {
    const metal = lows(titaniumSkeleton(pelvis), 'standard');
    for (const m of ['photon', 'proton'] as const) expect(metal[m].low).toBeLessThan(standard[m].low - 3);
  });
});

describe('harm to organs', () => {
  const even = (gray: number, n = 1000) => new Float32Array(n).fill(gray);
  it('compares the highest dose, the average or the share, whichever the limit is for', () => {
    expect(checkLimit('cord', even(49), 49, 1)!.verdict).toBe('close');
    expect(checkLimit('cord', even(20), 51, 1)!.verdict).toBe('over');
    expect(checkLimit('testes', even(1), 9, 1)).toMatchObject({ verdict: 'safe', used: 0.5 });
    const rectum = Float32Array.from({ length: 1000 }, (_, i) => (i < 550 ? 0 : 51));
    expect(checkLimit('rectum', rectum, 51, 1)!.used).toBeCloseTo(0.9, 5);
    expect(checkLimit('bowel', even(46, 200), 46, 1)!.verdict).toBe('over');
    expect(checkLimit('bowel', even(46, 200), 46, 0.5)!.verdict).toBe('safe');
    expect(checkLimit('breasts', even(99), 99, 1)).toBeNull();
  });
  it('counts the part of an organ that the plan leaves out', () => {
    expect(checkLimit('lungs', even(30, 1000), 30, 1)!.used).toBeCloseTo(Math.max(30 * 1000 / 2551 / 20, 100 * 1000 / 2551 / 30), 5);
  });
  it('knows the size of the whole organs in the body', () => {
    const { organ } = voxelize({ anatomy: woman }, { nx: 60, ny: 40, nz: 225, d: 0.8, x0: -24, y0: -16, z0: 0 });
    for (const id of ORGAN_IDS) {
      const whole = LIMITS[id]?.whole;
      if (whole) expect(organ.reduce((n, o) => n + Number(o === organIndex(id)), 0) * 0.8 ** 3 / whole, id).toBeCloseTo(1, 1);
    }
  });
  it.each([[woman, 'lung'], [woman, 'brain'], [woman, 'breast'], [woman, 'cervix'], [pelvis, 'prostate']] as const)('case %#: the standard plan treats the target within every limit, and too little or too much dose does not', (body, id) => {
    const p = buildPatient(body, id);
    const { prescription } = p.case;
    for (const m of ['photon', 'proton'] as const) {
      const doses = p.case.beams[m].map((b) => fastDose(p.volume, prepareBeam(p, m, b.angle, DEFAULT_MARGIN[m])));
      const at = (total: number) => summarize(p, combine(doses, beamFactors(p, doses, p.case.beams[m], total), p.volume.material.length), total);
      const [target, ...others] = at(prescription);
      expect(['full', 'edge'], m).toContain(coverage(target, prescription));
      for (const o of others) expect(o.check?.verdict, `${m} ${o.id}`).not.toBe('over');
      expect(coverage(at(0.6 * prescription)[0], prescription)).toBe('low');
      expect(coverage(at(1.2 * prescription)[0], prescription)).toBe('high');
    }
  });
  it('one photon beam to the prostate takes the hip over its limit', () => {
    const p = buildPatient(pelvis, 'prostate');
    const { beams, margins, total } = planFor(p.case, 'one-beam');
    const doses = beams.photon.map((b) => fastDose(p.volume, prepareBeam(p, 'photon', b.angle, margins.photon)));
    const all = summarize(p, combine(doses, beamFactors(p, doses, beams.photon, total), p.volume.material.length), total);
    expect(all.find((s) => s.id === 'femurs')!.check!.verdict).toBe('over');
  });
});
