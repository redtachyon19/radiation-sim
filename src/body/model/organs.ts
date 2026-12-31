import type { Sex } from './anatomy.ts';

export type OrganGroup = 'outside' | 'skeleton' | 'organ' | 'vessel' | 'target' | 'filling';

export interface Organ { name: string; group: OrganGroup; color: string; note: string }

const BONE = '#e6dcc6';

export const ORGANS = {
  skin: { name: 'Skin', group: 'outside', color: '#895a41', note: 'About 2 mm thick over the whole body.' },
  hair: { name: 'Hair', group: 'outside', color: '#1f1816', note: 'For looks only. Neither simulator sees it.' },
  muscle: { name: 'Muscles', group: 'outside', color: '#a8483f', note: 'About 440 separate muscles and tendons. In the simulators they are all one tissue.' },
  fat: { name: 'Fat', group: 'filling', color: '#e8c872', note: 'The soft layer between the skin and the muscles. It also fills the gaps between organs, which only the simulators show.' },
  skull: { name: 'Skull and jaw', group: 'skeleton', color: BONE, note: 'Dense bone. It hardens an X-ray beam before it reaches the brain.' },
  spine: { name: 'Spine', group: 'skeleton', color: BONE, note: '24 vertebrae with discs between them, and the sacrum.' },
  ribs: { name: 'Ribs and shoulders', group: 'skeleton', color: BONE, note: 'Twelve rib pairs, the breastbone, collarbones and shoulder blades.' },
  cartilage: { name: 'Cartilage', group: 'skeleton', color: '#b9cdcf', note: 'The tip of the nose, the front ends of the ribs, the voice box and the lining of the joints. Softer than bone, so a scan shows it much fainter.' },
  pelvis: { name: 'Pelvis', group: 'skeleton', color: BONE, note: 'The two hip bones, joined at the front.' },
  femurs: { name: 'Thigh bones', group: 'skeleton', color: BONE, note: 'The ball at the top is the hip joint. Too much dose can make it brittle.' },
  legs: { name: 'Lower legs and feet', group: 'skeleton', color: BONE, note: 'Shins, kneecaps and the small bones of the feet.' },
  arms: { name: 'Arms and hands', group: 'skeleton', color: BONE, note: 'For scans and treatment the arms are raised out of the way, as in a hospital.' },
  ligaments: { name: 'Ligaments', group: 'skeleton', color: '#e9e4d2', note: 'Tough bands that hold the bones of a joint together. The pads in the knee are listed as cartilage.' },
  brain: { name: 'Brain', group: 'organ', color: '#d9a3a8', note: 'Soft tissue inside a shell of bone, with fluid in the middle.' },
  brainstem: { name: 'Brainstem', group: 'organ', color: '#c58be0', note: 'Controls breathing and heartbeat, so its dose is limited strictly.' },
  csf: { name: 'Brain and spine fluid', group: 'filling', color: '#7fb6d6', note: 'Nearly water. It surrounds the brain and spinal cord.' },
  eyes: { name: 'Eyes and inner ears', group: 'organ', color: '#8fc7ea', note: 'The lens is among the most radiation-sensitive tissues.' },
  cord: { name: 'Spinal cord', group: 'organ', color: '#f0c541', note: 'Damage at one level affects everything below it, so the highest dose matters most.' },
  salivary: { name: 'Salivary glands', group: 'organ', color: '#d9b27c', note: 'Three pairs around the jaw. Too much dose leaves a dry mouth for good, so plans for the head and neck spare them.' },
  tongue: { name: 'Tongue', group: 'organ', color: '#cf7078', note: 'Almost all muscle, rooted at the small bone above the voice box.' },
  throat: { name: 'Throat', group: 'organ', color: '#c26a6e', note: 'The muscular wall behind the nose and mouth, the soft palate, the tonsils and the vocal folds. It is needed for swallowing.' },
  thyroid: { name: 'Thyroid', group: 'organ', color: '#b4574a', note: 'Wraps around the front of the windpipe. It takes up iodine, and it is sensitive to scattered dose.' },
  airway: { name: 'Airway', group: 'organ', color: '#9ad0d6', note: 'The windpipe and its branches. Filled with air.' },
  esophagus: { name: 'Esophagus', group: 'organ', color: '#cf8a5b', note: 'Runs behind the windpipe and heart.' },
  lungs: { name: 'Lungs', group: 'organ', color: '#6fa8dc', note: 'About a quarter of the density of water, so radiation travels much further in them.' },
  heart: { name: 'Heart', group: 'organ', color: '#c9403d', note: 'Muscle and valves around chambers filled with blood.' },
  liver: { name: 'Liver', group: 'organ', color: '#a4553f', note: 'The largest solid organ, under the right lung.' },
  gallbladder: { name: 'Gallbladder and bile ducts', group: 'organ', color: '#7f9a4a', note: 'A small pouch of bile under the liver. The ducts carry the bile on to the bowel.' },
  stomach: { name: 'Stomach', group: 'organ', color: '#d9917a', note: 'Holds a bubble of gas that shows up black on a scan.' },
  spleen: { name: 'Spleen', group: 'organ', color: '#8d5a86', note: 'Behind the stomach on the left.' },
  pancreas: { name: 'Pancreas', group: 'organ', color: '#d8b06a', note: 'Lies behind the stomach, close to the large vessels.' },
  kidneys: { name: 'Kidneys and ureters', group: 'organ', color: '#b5603c', note: 'Either side of the spine, each with a tube down to the bladder.' },
  glands: { name: 'Glands', group: 'organ', color: '#c9b36a', note: 'The thymus, the adrenal glands and the small glands in the head.' },
  bowel: { name: 'Bowel', group: 'organ', color: '#c79a78', note: 'Small and large intestine, with pockets of gas.' },
  bladder: { name: 'Bladder', group: 'organ', color: '#e2c35c', note: 'Filled with water here. In real patients it fills and empties, so it moves between treatments.' },
  rectum: { name: 'Rectum', group: 'organ', color: '#a9745a', note: 'Lies just behind the prostate in the man and the cervix in the woman, so those tumors are hard to treat.' },
  prostate: { name: 'Prostate', group: 'target', color: '#ff7a59', note: 'The target of the prostate case. It wraps around the urethra, right under the bladder.' },
  testes: { name: 'Testes', group: 'organ', color: '#c9a0b4', note: 'Very sensitive to radiation, so even scattered dose is checked.' },
  reproductive: { name: 'Penis and seminal vesicles', group: 'organ', color: '#c08a86', note: 'The seminal vesicles lie against the prostate and are often treated with it.' },
  uterus: { name: 'Uterus', group: 'organ', color: '#d9668f', note: 'Leans forward over the bladder and rests on the cervix.' },
  cervix: { name: 'Cervix', group: 'target', color: '#ff7a59', note: 'The target of the cervix case. It sits between the bladder and the rectum.' },
  ovaries: { name: 'Ovaries and tubes', group: 'organ', color: '#e8b86a', note: 'Very sensitive to radiation. A few gray can stop them working.' },
  vagina: { name: 'Vagina', group: 'organ', color: '#c08a86', note: 'Runs from the cervix down between the urethra and the rectum.' },
  breasts: { name: 'Milk glands', group: 'organ', color: '#e2a0ae', note: 'The glands and ducts inside the breasts. The rest of the breast is fat.' },
  arteries: { name: 'Arteries', group: 'vessel', color: '#d8352f', note: 'The vessels that carry blood away from the heart.' },
  veins: { name: 'Veins', group: 'vessel', color: '#4c6fd0', note: 'The vessels that carry blood back to the heart.' },
  nerves: { name: 'Nerves', group: 'vessel', color: '#f0d36a', note: 'The main nerves from the brain and spinal cord out to the fingers and toes.' },
  lymph: { name: 'Lymph nodes', group: 'vessel', color: '#7fc06a', note: 'Small filters along the lymph vessels. Cancer often spreads to them first, so many plans treat whole groups of them.' },
  linings: { name: 'Heart bag and omentum', group: 'organ', color: '#e6cf8c', note: 'The bag around the heart, and the apron of fat that hangs in front of the bowel. Both are off at first, because they cover what lies behind them.' },
  tumor: { name: 'Tumor', group: 'target', color: '#ff7a59', note: 'The target of the chosen treatment case.' },
  tank: { name: 'Rest of the water', group: 'filling', color: '#7fb6d6', note: 'Water around the target.' },
} as const satisfies Record<string, Organ>;

export type OrganId = keyof typeof ORGANS;
const MALE: readonly OrganId[] = ['prostate', 'testes', 'reproductive'];
/** What is left of the man, who is cut down to his pelvis. */
const PELVIS: ReadonlySet<OrganId> = new Set([...MALE, 'skin', 'hair', 'muscle', 'fat', 'spine', 'pelvis', 'femurs', 'csf', 'kidneys', 'bowel', 'bladder', 'rectum', 'arteries', 'veins', 'tumor', 'tank']);
export const belongsTo = (id: OrganId, sex: Sex) => (sex === 'male' ? PELVIS.has(id) : !MALE.includes(id));
/** The body systems that the list of parts is sorted by. */
export const SYSTEMS: readonly (readonly [string, readonly OrganId[]])[] = [
  ['Integumentary system', ['skin', 'hair', 'fat']],
  ['Muscular system', ['muscle']],
  ['Skeletal system', ['skull', 'spine', 'ribs', 'pelvis', 'arms', 'femurs', 'legs', 'cartilage', 'ligaments']],
  ['Nervous system', ['brain', 'brainstem', 'cord', 'nerves', 'eyes']],
  ['Cardiovascular system', ['heart', 'arteries', 'veins', 'linings']],
  ['Lymphatic system', ['lymph', 'spleen']],
  ['Respiratory system', ['airway', 'lungs']],
  ['Digestive system', ['salivary', 'tongue', 'throat', 'esophagus', 'stomach', 'liver', 'gallbladder', 'pancreas', 'bowel', 'rectum']],
  ['Endocrine system', ['thyroid', 'glands']],
  ['Urinary system', ['kidneys', 'bladder']],
  ['Reproductive system', ['uterus', 'cervix', 'ovaries', 'vagina', 'breasts', 'prostate', 'testes', 'reproductive']],
];
export const ORGAN_IDS = Object.keys(ORGANS) as OrganId[];
export const organIndex = (id: OrganId) => ORGAN_IDS.indexOf(id);
