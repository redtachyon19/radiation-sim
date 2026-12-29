import { describe, expect, it } from 'vitest';
import { anatomy, female } from '../../scripts/body/read.ts';
import type { Modality } from '../../src/therapy/model/beam.ts';
import { buildPatient } from '../../src/therapy/model/cases.ts';
import { GOOD_PLANS, judge, shareAbove, startingPlan, type Recipe } from '../../src/therapy/model/goals.ts';
import * as P from '../../src/therapy/model/plan.ts';
import { PATIENTS } from '../../src/patient/patients.ts';

describe.each(PATIENTS.map((p) => [p.id, p] as const))('goals for %s', (_, { sex, case: id }) => {
  const patient = buildPatient(sex === 'male' ? anatomy : female, id);
  const { prescription } = patient.case;
  const result = (m: Modality, { beams, margin }: Recipe) => {
    const doses = beams.map((b) => P.fastDose(patient.volume, P.prepareBeam(patient, m, b.angle, margin)));
    const dose = P.combine(doses, P.beamFactors(patient, doses, beams, prescription), patient.volume.material.length);
    return judge(id, prescription, P.summarize(patient, dose, prescription), P.hotSpot(patient, dose));
  };
  it('are not all met by the first try', () => expect(result('photon', startingPlan(id).photon).every((g) => g.met)).toBe(false));
  it.each(['photon', 'proton'] as const)('can all be met with %ss', (m) => {
    expect(result(m, GOOD_PLANS[id][m]).filter((g) => !g.met)).toEqual([]);
  });
});

it('reads the share of an organ between two points of the curve', () => {
  const volumeAbove = Float32Array.from({ length: P.DVH_POINTS }, (_, i) => 100 - i);
  expect(shareAbove({ id: 'lungs', mean: 0, high: 0, low: 0, volumeAbove }, 30.3, 60)).toBeCloseTo(100 - 30.3 / 0.72, 3);
});
