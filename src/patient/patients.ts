import type { Sex } from '../body/model/anatomy.ts';
import type { CaseId } from '../therapy/model/cases.ts';
import type { WindowName } from '../ct/model/settings.ts';

export const STEPS = [
  { id: 'problem', name: 'The problem' }, { id: 'scan', name: 'Find it' }, { id: 'plan', name: 'Aim' }, { id: 'check', name: 'Check' },
] as const;
export type StepId = (typeof STEPS)[number]['id'];

export interface PatientCase {
  id: string; sex: Sex; case: Exclude<CaseId, 'water'>; name: string; headline: string; teaser: string;
  problem: string; clue: string; found: string; window: WindowName; exposure: number; twin?: string; listed: boolean;
}

const LUNG = {
  case: 'lung', name: 'Lung tumor', teaser: 'Air barely slows a beam, so healthy lung is easy to hit by accident.',
  clue: 'Lung is mostly air, so it shows up nearly black. Look for a solid round spot that does not belong there.',
  found: 'Easy to see, because a solid tumor sits in air-filled lung.', window: 'soft', exposure: 200,
} as const;
const BRAIN = {
  case: 'brain', name: 'Brain tumor', teaser: 'The brainstem and the eyes are close by, and neither recovers from damage.',
  clue: 'Tumor and brain stop X-rays almost equally, so the contrast is turned up. Look near the front for a round patch slightly darker than the brain around it.',
  found: 'Hard to see, because tumor and brain are nearly the same density. Real scans often use a dye to help.', window: 'brain', exposure: 400,
} as const;

export const PATIENTS: PatientCase[] = [
  {
    ...LUNG, id: 'lung', sex: 'male', twin: 'lung-woman', listed: true, headline: 'A solid tumor deep in the right lung',
    problem: 'It is about 3.5 cm wide, with the heart, the spinal cord and the food pipe all within reach of a badly aimed beam.',
  },
  {
    ...BRAIN, id: 'brain', sex: 'female', twin: 'brain-man', listed: true, headline: 'A tumor near the front of the brain',
    problem: 'It is about 3 cm wide and closed in by skull. Every beam has to pass through healthy brain to reach it.',
  },
  {
    id: 'prostate', sex: 'male', case: 'prostate', listed: true, name: 'Prostate cancer', headline: 'A small target between two organs that must be spared',
    teaser: 'Bladder in front, rectum behind, hip bones on both sides.',
    problem: 'The prostate lies in the middle of the pelvis. The bladder touches it on one side and the rectum on the other, and beams from the side go straight through the hips.',
    clue: 'Look in the middle, between the hip bones. The prostate is a rounded patch, slightly darker than the muscle beside it.',
    found: 'Hard to see, because the muscle beside it is nearly the same density.', window: 'soft', exposure: 400,
  },
  {
    id: 'breast', sex: 'female', case: 'breast', listed: true, name: 'Breast tumor', headline: 'A small tumor close to the surface',
    teaser: 'Shallow, but the heart and a lung lie right behind it.',
    problem: 'It is about 2.5 cm wide in the left breast. It is easy to reach, but any beam aimed straight in carries on into the lung and towards the heart.',
    clue: 'Fat shows up dark gray. Look in the breast on the right of the picture, which is her left, for a solid round spot.',
    found: 'Clear against fat, but milk glands look much the same. That is one reason dense breasts are harder to screen.', window: 'soft', exposure: 200,
  },
  {
    id: 'cervix', sex: 'female', case: 'cervix', listed: true, name: 'Cervical cancer', headline: 'A deep target in the center of the pelvis',
    teaser: 'As deep as a target can be, so every beam crosses healthy tissue first.',
    problem: 'The cervix sits low in the pelvis with the bladder in front and the rectum behind. No direction gives a short way in.',
    clue: 'Look for a rounded patch right in the middle, ringed by darker fat.',
    found: 'Visible where fat surrounds it, and hard to separate where it meets the uterus.', window: 'soft', exposure: 400,
  },
  {
    ...LUNG, id: 'lung-woman', sex: 'female', twin: 'lung', listed: false, headline: 'A solid tumor at the back of the right lung',
    problem: 'It is about 3 cm wide and sits close to the ribs. The heart, the spinal cord and the food pipe are within reach of a badly aimed beam.',
  },
  {
    ...BRAIN, id: 'brain-man', sex: 'male', twin: 'brain', listed: false, headline: 'A tumor near the front of the brain',
    problem: 'It is about 3.5 cm wide and closed in by skull. Every beam has to pass through healthy brain to reach it.',
  },
];
export const patientById = (id: string) => PATIENTS.find((p) => p.id === id) ?? null;
