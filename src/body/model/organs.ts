export type OrganGroup = 'surface' | 'skeleton' | 'organ' | 'target';

export interface Organ { name: string; group: OrganGroup; color: string; note: string }

export const ORGANS = {
  body: { name: 'Body', group: 'surface', color: '#c9a48d', note: 'Skin, a layer of fat and the muscle under it.' },
  skull: { name: 'Skull and jaw', group: 'skeleton', color: '#e9e0cd', note: 'Dense bone. It hardens an X-ray beam before it reaches the brain.' },
  spine: { name: 'Spine', group: 'skeleton', color: '#e9e0cd', note: '24 vertebrae with discs between them, and the sacrum.' },
  ribs: { name: 'Ribs and shoulder girdle', group: 'skeleton', color: '#e9e0cd', note: 'Ten sloping rib pairs, the breastbone, collarbones and shoulder blades.' },
  pelvis: { name: 'Pelvis', group: 'skeleton', color: '#e9e0cd', note: 'The hip bones, joined at the front.' },
  femurs: { name: 'Femoral heads', group: 'skeleton', color: '#e9e0cd', note: 'The ball of each hip joint. Too much dose can make it brittle.' },
  brain: { name: 'Brain', group: 'organ', color: '#d9a3a8', note: 'Soft tissue inside a shell of bone, with fluid in the middle.' },
  brainstem: { name: 'Brainstem', group: 'organ', color: '#c58be0', note: 'Controls breathing and heartbeat, so its dose is limited strictly.' },
  eyes: { name: 'Eyes', group: 'organ', color: '#8fc7ea', note: 'The lens is among the most radiation-sensitive tissues.' },
  cord: { name: 'Spinal cord', group: 'organ', color: '#f0c541', note: 'Damage at one level affects everything below it, so the highest dose matters most.' },
  airway: { name: 'Airway', group: 'organ', color: '#9ad0d6', note: 'The windpipe, main bronchi and sinuses. Filled with air.' },
  esophagus: { name: 'Esophagus', group: 'organ', color: '#cf8a5b', note: 'Runs behind the windpipe and heart.' },
  lungs: { name: 'Lungs', group: 'organ', color: '#6fa8dc', note: 'About a quarter of the density of water, so radiation travels much further in them.' },
  heart: { name: 'Heart', group: 'organ', color: '#d2504c', note: 'Muscle around blood-filled chambers, with the aorta behind.' },
  liver: { name: 'Liver', group: 'organ', color: '#a4553f', note: 'The largest solid organ, under the right lung.' },
  stomach: { name: 'Stomach', group: 'organ', color: '#d9917a', note: 'Holds a bubble of gas that shows up black on a scan.' },
  spleen: { name: 'Spleen', group: 'organ', color: '#8d5a86', note: 'Behind the stomach on the left.' },
  kidneys: { name: 'Kidneys', group: 'organ', color: '#b5603c', note: 'Either side of the spine.' },
  bowel: { name: 'Bowel', group: 'organ', color: '#c79a78', note: 'Loops of soft tissue with pockets of gas.' },
  bladder: { name: 'Bladder', group: 'organ', color: '#e2c35c', note: 'Sits directly in front of and above the prostate.' },
  prostate: { name: 'Prostate', group: 'target', color: '#ff7a59', note: 'The target of the prostate case.' },
  rectum: { name: 'Rectum', group: 'organ', color: '#a9745a', note: 'Touches the back of the prostate, which makes that case hard.' },
  tumor: { name: 'Tumor', group: 'target', color: '#ff7a59', note: 'The target of the chosen treatment case.' },
} as const satisfies Record<string, Organ>;

export type OrganId = keyof typeof ORGANS;
export const ORGAN_IDS = Object.keys(ORGANS) as OrganId[];
export const organIndex = (id: OrganId) => ORGAN_IDS.indexOf(id);
