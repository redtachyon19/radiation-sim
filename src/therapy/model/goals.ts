import type { OrganId } from '../../body/model/organs.ts';
import type { Beam, Modality } from './beam.ts';
import type { CaseId } from './cases.ts';
import { DVH_POINTS, DVH_SPAN, type StructureDose } from './plan.ts';

type Measure = { kind: 'mean' } | { kind: 'highest' } | { kind: 'share'; above: number };
export interface Limit { organ: OrganId; measure: Measure; limit: number; why: string; source: string }

export const COVER = 0.9;
export const HOT_SPOT = 1.07;

const share = (organ: OrganId, above: number, limit: number, why: string, source = 'QUANTEC'): Limit => ({ organ, measure: { kind: 'share', above }, limit, why, source });
const highest = (organ: OrganId, limit: number, why: string, source = 'QUANTEC'): Limit => ({ organ, measure: { kind: 'highest' }, limit, why, source });
const mean = (organ: OrganId, limit: number, why: string, source = 'QUANTEC'): Limit => ({ organ, measure: { kind: 'mean' }, limit, why, source });

const LUNGS = share('lungs', 20, 30, 'More than this often inflames the lungs.');
const HEART = share('heart', 25, 10, 'More than this raises the risk of heart disease years later.');
const RECTUM = share('rectum', 50, 50, 'More than this can cause lasting bleeding.');

export const LIMITS: Record<Exclude<CaseId, 'water'>, Limit[]> = {
  lung: [LUNGS, HEART, highest('cord', 50, 'More than this can cause paralysis.'), mean('esophagus', 34, 'More than this makes swallowing painful.')],
  brain: [highest('brainstem', 54, 'It controls breathing and heartbeat.'), highest('eyes', 45, 'More than this can cause blindness.', 'Emami')],
  prostate: [RECTUM, share('bladder', 65, 50, 'More than this can damage the bladder wall.', 'RTOG 0415'), highest('femurs', 52, 'More than this can kill bone in the hip joint.', 'Emami')],
  breast: [LUNGS, HEART],
  cervix: [RECTUM, share('bladder', 45, 35, 'More than this can damage the bladder wall.', 'RTOG 0418')],
};

export interface Goal { id: string; organ: OrganId | null; text: string; why: string; value: number; limit: number; unit: string; atLeast: boolean; met: boolean }

export function shareAbove(s: StructureDose, dose: number, prescription: number): number {
  const at = (dose / (DVH_SPAN * prescription)) * (DVH_POINTS - 1);
  if (at >= DVH_POINTS - 1) return s.volumeAbove[DVH_POINTS - 1];
  const i = Math.floor(at);
  return s.volumeAbove[i] + (at - i) * (s.volumeAbove[i + 1] - s.volumeAbove[i]);
}

const measured = (s: StructureDose, m: Measure, prescription: number) =>
  (m.kind === 'mean' ? s.mean : m.kind === 'highest' ? s.high : shareAbove(s, m.above, prescription));
export const describe = ({ measure: m, limit }: Limit) =>
  (m.kind === 'mean' ? `Average below ${limit} Gy` : m.kind === 'highest' ? `Highest dose below ${limit} Gy` : `Less than ${limit}% gets ${m.above} Gy`);

export function judge(id: CaseId, prescription: number, structures: StructureDose[], hotSpot: number): Goal[] {
  const [target, ...rest] = structures;
  const goals: Goal[] = [
    { id: 'cover', organ: target.id as OrganId, text: `95% of it gets at least ${+(COVER * prescription).toFixed(1)} Gy`, why: 'Cells that get less may survive, and the cancer can return.', value: target.low, limit: COVER * prescription, unit: 'Gy', atLeast: true, met: target.low >= COVER * prescription },
    { id: 'hot', organ: null, text: `Hottest spot below ${+(HOT_SPOT * prescription).toFixed(1)} Gy`, why: 'A single strong beam burns the tissue it enters through.', value: hotSpot, limit: HOT_SPOT * prescription, unit: 'Gy', atLeast: false, met: hotSpot < HOT_SPOT * prescription },
  ];
  if (id !== 'water') for (const l of LIMITS[id]) {
    const s = rest.find((r) => r.id === l.organ);
    if (!s) continue;
    const value = measured(s, l.measure, prescription);
    goals.push({ id: l.organ, organ: l.organ, text: describe(l), why: l.why, value, limit: l.limit, unit: l.measure.kind === 'share' ? '%' : 'Gy', atLeast: false, met: value < l.limit });
  }
  return goals;
}

export interface Recipe { beams: Beam[]; margin: number }
const recipe = (margin: number, ...beams: (number | [angle: number, weight: number])[]): Recipe => ({ margin, beams: beams.map((b) => (typeof b === 'number' ? { angle: b, weight: 1 } : { angle: b[0], weight: b[1] })) });

export const startingPlan = (id: CaseId): Record<Modality, Recipe> => ({ photon: recipe(0.8, id === 'breast' ? 130 : 0), proton: recipe(0.5, 0) });

export const GOOD_PLANS: Record<Exclude<CaseId, 'water'>, Record<Modality, Recipe>> = {
  lung: { photon: recipe(0.8, 200, 260, 320), proton: recipe(0.8, 200, 270) },
  brain: { photon: recipe(0.8, 40, 100, 160, 220, 320), proton: recipe(0.5, 50, 110) },
  prostate: { photon: recipe(0.8, [90, 0.6], [270, 0.6], 0, 180), proton: recipe(0.8, 90, 270) },
  breast: { photon: recipe(0.8, 310, 130), proton: recipe(0.8, 20, 60) },
  cervix: { photon: recipe(0.8, 90, 270, 0, 180), proton: recipe(0.8, 90, 270) },
};
