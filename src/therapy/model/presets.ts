import type { Beam, Modality } from './beam.ts';
import type { CaseId, TreatmentCase } from './cases.ts';
import { DEFAULT_MARGIN } from './plan.ts';

export interface PlanChoice { beams: Record<Modality, Beam[]>; margins: Record<Modality, number> }
export interface Preset { id: string; name: string; note?: string; change: (standard: PlanChoice) => Partial<PlanChoice> }

const both = <T,>(make: (m: Modality) => T): Record<Modality, T> => ({ photon: make('photon'), proton: make('proton') });
const RING: Beam[] = [0, 60, 120, 180, 240, 300].map((angle) => ({ angle, weight: 1 }));

/** Shortcuts for the settings, to treat the same target in other ways. What to treat is a choice of its own. */
export const PRESETS: Preset[] = [
  { id: 'standard', name: 'Standard plan', change: () => ({}) },
  { id: 'one-beam', name: 'One beam', note: 'Everything in its path pays the whole price. Compare photons with protons.', change: ({ beams }) => ({ beams: both((m) => beams[m].slice(0, 1)) }) },
  { id: 'ring', name: 'Six beams around', note: 'The same dose in the target, spread thinly over much more of the body.', change: () => ({ beams: both(() => RING) }) },
  { id: 'no-margin', name: 'No margin', note: 'The beam fits the target exactly, so its edge gets too little.', change: () => ({ margins: both(() => 0) }) },
  { id: 'wide-margin', name: 'Wide margin', note: 'The target is safely covered, and so is a lot of healthy tissue around it.', change: () => ({ margins: both(() => 2) }) },
];

export const standardPlan = (c: TreatmentCase): PlanChoice => ({ beams: c.beams, margins: DEFAULT_MARGIN });
export function planFor(c: TreatmentCase, id: string): PlanChoice {
  const standard = standardPlan(c);
  return { ...standard, ...PRESETS.find((e) => e.id === id)!.change(standard) };
}
/** The tank has one beam to begin with. */
export const presetsFor = (id: CaseId) => PRESETS.filter((e) => id !== 'water' || e.id !== 'one-beam');
