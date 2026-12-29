import type { Sex } from './anatomy.ts';

export type OrganGroup = 'outside' | 'skeleton' | 'organ' | 'vessel' | 'target' | 'filling';

export interface Organ { name: string; group: OrganGroup; color: string; note: string }

const BONE = '#e6dcc6';

export const ORGANS = {
  skin: { name: 'Skin', group: 'outside', color: '#895a41', note: 'About 2 mm thick over the whole body.' },
  hair: { name: 'Hair', group: 'outside', color: '#1f1816', note: 'For looks only. Neither simulator sees it.' },
  muscle: { name: 'Muscles', group: 'outside', color: '#a8483f', note: 'About 440 separate muscles and tendons. In the simulators they are all one tissue.' },
  fat: { name: 'Fat', group: 'filling', color: '#e8c872', note: 'Fills the space between the skin and everything else.' },
  skull: { name: 'Skull and jaw', group: 'skeleton', color: BONE, note: 'Dense bone. It hardens an X-ray beam before it reaches the brain.' },
  spine: { name: 'Spine', group: 'skeleton', color: BONE, note: '24 vertebrae with discs between them, and the sacrum.' },
  ribs: { name: 'Ribs and shoulders', group: 'skeleton', color: BONE, note: 'Twelve rib pairs, the breastbone, collarbones and shoulder blades.' },
  cartilage: { name: 'Cartilage', group: 'skeleton', color: '#b9cdcf', note: 'The tip of the nose, the front ends of the ribs and the voice box. Softer than bone, so a scan shows it much fainter.' },
  pelvis: { name: 'Pelvis', group: 'skeleton', color: BONE, note: 'The two hip bones, joined at the front.' },
  femurs: { name: 'Thigh bones', group: 'skeleton', color: BONE, note: 'The ball at the top is the hip joint. Too much dose can make it brittle.' },
  legs: { name: 'Lower legs and feet', group: 'skeleton', color: BONE, note: 'Shins, kneecaps and the small bones of the feet.' },
  arms: { name: 'Arms and hands', group: 'skeleton', color: BONE, note: 'For scans and treatment the arms are raised out of the way, as in a hospital.' },
  brain: { name: 'Brain', group: 'organ', color: '#d9a3a8', note: 'Soft tissue inside a shell of bone, with fluid in the middle.' },
  brainstem: { name: 'Brainstem', group: 'organ', color: '#c58be0', note: 'Controls breathing and heartbeat, so its dose is limited strictly.' },
  csf: { name: 'Brain and spine fluid', group: 'filling', color: '#7fb6d6', note: 'Nearly water. It surrounds the brain and spinal cord.' },
  eyes: { name: 'Eyes and optic nerves', group: 'organ', color: '#8fc7ea', note: 'The lens is among the most radiation-sensitive tissues.' },
  cord: { name: 'Spinal cord', group: 'organ', color: '#f0c541', note: 'Damage at one level affects everything below it, so the highest dose matters most.' },
  airway: { name: 'Airway', group: 'organ', color: '#9ad0d6', note: 'The windpipe and its branches. Filled with air.' },
  esophagus: { name: 'Esophagus', group: 'organ', color: '#cf8a5b', note: 'Runs behind the windpipe and heart.' },
  lungs: { name: 'Lungs', group: 'organ', color: '#6fa8dc', note: 'About a quarter of the density of water, so radiation travels much further in them.' },
  heart: { name: 'Heart', group: 'organ', color: '#c9403d', note: 'Muscle and valves around chambers filled with blood.' },
  liver: { name: 'Liver', group: 'organ', color: '#a4553f', note: 'The largest solid organ, under the right lung.' },
  gallbladder: { name: 'Gallbladder', group: 'organ', color: '#7f9a4a', note: 'A small pouch of bile under the liver.' },
  stomach: { name: 'Stomach', group: 'organ', color: '#d9917a', note: 'Holds a bubble of gas that shows up black on a scan.' },
  spleen: { name: 'Spleen', group: 'organ', color: '#8d5a86', note: 'Behind the stomach on the left.' },
  pancreas: { name: 'Pancreas', group: 'organ', color: '#d8b06a', note: 'Lies behind the stomach, close to the large vessels.' },
  kidneys: { name: 'Kidneys and ureters', group: 'organ', color: '#b5603c', note: 'Either side of the spine, each with a tube down to the bladder.' },
  glands: { name: 'Glands', group: 'organ', color: '#c9b36a', note: 'The thymus, the adrenal glands and the small glands in the head.' },
  bowel: { name: 'Bowel', group: 'organ', color: '#c79a78', note: 'Small and large intestine, with pockets of gas.' },
  bladder: { name: 'Bladder', group: 'organ', color: '#e2c35c', note: 'Filled with water here. In real patients it fills and empties, so it moves between treatments.' },
  rectum: { name: 'Rectum', group: 'organ', color: '#a9745a', note: 'Lies just behind the prostate in the man and the cervix in the woman, so those tumors are hard to treat.' },
  prostate: { name: 'Prostate', group: 'target', color: '#ff7a59', note: 'The target of the prostate case.' },
  testes: { name: 'Testes', group: 'organ', color: '#c9a0b4', note: 'Very sensitive to radiation, so even scattered dose is checked.' },
  reproductive: { name: 'Penis and seminal vesicles', group: 'organ', color: '#c08a86', note: 'The seminal vesicles lie against the prostate and are often treated with it.' },
  uterus: { name: 'Uterus', group: 'organ', color: '#d9668f', note: 'Leans forward over the bladder and rests on the cervix.' },
  cervix: { name: 'Cervix', group: 'target', color: '#ff7a59', note: 'The target of the cervix case. It sits between the bladder and the rectum.' },
  ovaries: { name: 'Ovaries and tubes', group: 'organ', color: '#e8b86a', note: 'Very sensitive to radiation. A few gray can stop them working.' },
  vagina: { name: 'Vagina', group: 'organ', color: '#c08a86', note: 'Runs from the cervix down between the urethra and the rectum.' },
  breasts: { name: 'Milk glands', group: 'organ', color: '#e2a0ae', note: 'The glands and ducts inside the breasts. The rest of the breast is fat.' },
  arteries: { name: 'Arteries', group: 'vessel', color: '#d8352f', note: 'The aorta and the main vessels that carry blood away from the heart.' },
  veins: { name: 'Veins', group: 'vessel', color: '#4c6fd0', note: 'The main vessels that carry blood back to the heart.' },
  tumor: { name: 'Tumor', group: 'target', color: '#ff7a59', note: 'The target of the chosen treatment case.' },
  tank: { name: 'Rest of the water', group: 'filling', color: '#7fb6d6', note: 'Water around the target.' },
} as const satisfies Record<string, Organ>;

export type OrganId = keyof typeof ORGANS;
const ONLY: Partial<Record<OrganId, Sex>> = {
  prostate: 'male', testes: 'male', reproductive: 'male', uterus: 'female', cervix: 'female', ovaries: 'female', vagina: 'female', breasts: 'female',
};
export const belongsTo = (id: OrganId, sex: Sex) => (ONLY[id] ?? sex) === sex;
export const ORGAN_IDS = Object.keys(ORGANS) as OrganId[];
export const organIndex = (id: OrganId) => ORGAN_IDS.indexOf(id);
