import type { Piece } from './layers.ts';
import type { OrganId } from './organs.ts';

export const SKIN = new Set(['head', 'torso', 'legs', 'arms', 'groin']);

export type Sample = readonly [string, number, number];
const bone = ['bone', 5, .43] as const;
const gland = ['gland', 4, .47] as const;
const lining = ['membrane', 5, .58] as const;
const duct = ['mucosa', 3, .38] as const;
const nerve = ['nerve', 6, .52] as const;
const tendon = ['tendon', 5, .55] as const;
const tissues: Partial<Record<OrganId, Sample>> = {
  heart: ['heart', 6, .73], liver: ['liver', 7, .81], lungs: ['lung', 9, .81], kidneys: ['kidney', 5, .52],
  stomach: ['stomach', 7, .77], bowel: ['intestine', 5, .7], rectum: ['colon', 6, .72],
  pancreas: ['pancreas', 5, .85], spleen: ['spleen', 7, .75], gallbladder: ['bile', 5, .77],
  bladder: ['bladder', 6, .74], uterus: ['uterus', 6, .74], cervix: ['uterus', 4, .57],
  brain: ['cortex', 7, .72], brainstem: nerve, cord: nerve, nerves: nerve, glands: gland,
  thyroid: gland, salivary: gland, breasts: gland, cartilage: ['cartilage', 5, .59],
  skull: bone, arms: bone, legs: bone, ribs: bone, femurs: bone, spine: bone, pelvis: bone,
  ligaments: tendon, fat: ['fat', 5, .55], muscle: ['muscle', 6, .46], linings: lining,
  ovaries: ['ovary', 3, .69], prostate: ['prostate', 4, .72], testes: ['tunica', 4, .72],
  reproductive: ['membrane', 4, .48], airway: duct, esophagus: duct, throat: duct, vagina: duct,
  tongue: ['tongue', 3, .66], arteries: ['vessel', 2.6, .8], veins: ['vascular', 2.6, .8],
  lymph: ['membrane', 3, .46],
};

const osseous = new Set<OrganId>(['skull','spine','ribs','pelvis','femurs','legs','arms']);
export function isBone(organ: OrganId, title: string) {
  if (organ === 'eyes') return /\b(incus|malleus|stapes)\b/i.test(title);
  return osseous.has(organ) && !/tooth|teeth|cartilage|ligament|dis[ck]|meniscus|tendon/i.test(title);
}

export function sampleFor({ organ, title, texture }: Pick<Piece,'organ'|'title'|'texture'>): Sample | undefined {
  if (texture) return;
  if (organ === 'arteries' || organ === 'veins') return tissues[organ];
  if (organ === 'eyes') {
    if (isBone(organ,title)) return bone;
    if (/optic/i.test(title)) return ['optic', 6, .52];
    if (/cochlea|semicircular/i.test(title)) return tissues.cartilage;
    return;
  }
  if (/intervertebral dis[ck]/i.test(title)) return tissues.cartilage;
  if (/tooth/i.test(title)) return ['cartilage', 3, .15];
  if (/ligament/i.test(title)) return tendon;
  if (/ureter|urethra|duct|fallopian tube|calyces|cavity of uterus/i.test(title)) return duct;
  if (/valve|pericardium/i.test(title)) return lining;
  if (/renal pyramids/i.test(title)) return ['kidney', 3, .36];
  if (/colon|taenia|appendix/i.test(title)) return ['colon', 6, .68];
  if (/white matter|commissure|fornix|internal capsule|corpus callosum|stria /i.test(title)) return nerve;
  if (organ === 'brain' && !/gyr|lob|cerebellum|insula|precuneus|cortex/i.test(title)) return ['cortex', 5, .29];
  if (/omentum/i.test(title)) return ['fat', 6, .68];
  if (/epididymis|seminal vesicle|tonsil/i.test(title)) return gland;
  return tissues[organ];
}
