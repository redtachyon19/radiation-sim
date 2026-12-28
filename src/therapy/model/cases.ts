import { OUTSIDE, tumorOf, type Anatomy, type Sex, type TumorSite } from '../../body/model/anatomy.ts';
import { AIR, materialIndex } from '../../body/model/materials.ts';
import { ORGAN_IDS, organIndex, type OrganId } from '../../body/model/organs.ts';
import { voxelize, type Grid, type Volume } from '../../body/model/voxels.ts';
import type { Beam, Modality, Vec3 } from './beam.ts';

export type CaseId = 'lung' | 'brain' | 'prostate' | 'breast' | 'cervix' | 'water';

export interface TreatmentCase {
  id: CaseId;
  name: string;
  note: string;
  prescription: number;
  target: OrganId;
  isocenter: Vec3;
  halfHeight: number;
  watch: OrganId[];
  beams: Record<Modality, Beam[]>;
}

const at = (...angles: number[]): Beam[] => angles.map((angle) => ({ angle, weight: 1 }));

const shared = (sex: Sex): TreatmentCase[] => [
  {
    id: 'lung', name: 'Lung', note: 'A solid tumor surrounded by air-filled tissue that hardly slows the beam.',
    prescription: 60, target: 'tumor', isocenter: [...tumorOf(sex, 'lung').center], halfHeight: 8,
    watch: ['lungs', 'heart', 'cord', 'esophagus'], beams: { photon: at(200, 260, 320), proton: at(200, 270) },
  },
  {
    id: 'brain', name: 'Brain', note: 'A tumor near the front of the brain, with the brainstem and eyes nearby.',
    prescription: 54, target: 'tumor', isocenter: [...tumorOf(sex, 'brain').center], halfHeight: 8,
    watch: ['brain', 'brainstem', 'eyes'], beams: { photon: at(50, 110, 350), proton: at(50, 110) },
  },
];
const TANK: TreatmentCase = {
  id: 'water', name: 'Water tank', note: 'A cube of water, the standard way to measure a beam. The target is a block in the middle.',
  prescription: 2, target: 'tumor', isocenter: [0, 0, 0], halfHeight: 15,
  watch: ['tank'], beams: { photon: at(0), proton: at(0) },
};

export const CASES: Record<Sex, TreatmentCase[]> = {
  male: [
    ...shared('male'),
    {
      id: 'prostate', name: 'Prostate', note: 'A deep target between the bladder and the rectum.',
      prescription: 78, target: 'prostate', isocenter: [-0.1, 1.6, 79.6], halfHeight: 9.6,
      watch: ['rectum', 'bladder', 'femurs', 'testes'], beams: { photon: at(90, 270, 0, 180), proton: at(90, 270) },
    },
    TANK,
  ],
  female: [
    ...shared('female'),
    {
      id: 'breast', name: 'Breast', note: 'A shallow tumor in the left breast. The beams skim past the lung and heart.',
      prescription: 50, target: 'tumor', isocenter: [...tumorOf('female', 'breast').center], halfHeight: 8,
      watch: ['breasts', 'lungs', 'heart', 'ribs'], beams: { photon: at(310, 130), proton: at(10, 50) },
    },
    {
      id: 'cervix', name: 'Cervix', note: 'A deep target with the bladder in front and the rectum behind.',
      prescription: 50, target: 'cervix', isocenter: [0, 1.3, 82.2], halfHeight: 9.6,
      watch: ['rectum', 'bladder', 'bowel', 'ovaries'], beams: { photon: at(90, 270, 0, 180), proton: at(90, 270) },
    },
    TANK,
  ],
};
export function caseById(sex: Sex, id: CaseId): TreatmentCase {
  const found = CASES[sex].find((c) => c.id === id);
  if (!found) throw new Error(`No ${id} case for the ${sex} body`);
  return found;
}

export const tumorSite = (id: CaseId): TumorSite | null => (id === 'lung' || id === 'brain' || id === 'breast' ? id : null);

export const VOXEL = 0.4;

export interface Patient { sex: Sex; case: TreatmentCase; volume: Volume; target: Uint32Array; structures: { id: OrganId; voxels: Uint32Array }[] }

const select = (volume: Volume, organ: number) =>
  Uint32Array.from([...volume.organ.keys()].filter((v) => volume.organ[v] === organ && volume.material[v] !== AIR));

export function buildPatient(anatomy: Anatomy, id: CaseId, d = VOXEL): Patient {
  const c = caseById(anatomy.sex, id);
  let volume: Volume;
  if (id === 'water') {
    const n = Math.round(30 / d);
    const grid: Grid = { nx: n, ny: n, nz: n, d, x0: -15, y0: -15, z0: -15 };
    const material = new Uint8Array(n ** 3).fill(materialIndex('water'));
    const organ = new Uint8Array(n ** 3).fill(organIndex('tank'));
    volume = { grid, material, organ };
    for (let v = 0; v < organ.length; v++) {
      const [x, y, z] = [v % n, Math.floor(v / n) % n, Math.floor(v / (n * n))].map((i) => (i + 0.5) * d - 15);
      if (Math.abs(x) < 2.5 && Math.abs(y) < 2.5 && Math.abs(z) < 2.5) organ[v] = organIndex('tumor');
    }
  } else {
    const front = anatomy.sex === 'male' ? -14 : -16;
    const nz = Math.round((2 * c.halfHeight) / d);
    const grid: Grid = {
      nx: Math.round(48 / d), ny: Math.round((14 - front) / d), nz, d, x0: -24, y0: front, z0: c.isocenter[2] - c.halfHeight,
    };
    volume = voxelize({ anatomy, tumor: tumorSite(id) }, grid);
  }
  const structure = (organ: OrganId) => ({ id: organ, voxels: select(volume, organIndex(organ)) });
  return { sex: anatomy.sex, case: c, volume, target: structure(c.target).voxels, structures: [structure(c.target), ...c.watch.map(structure)] };
}

export const isInside = (volume: Volume, v: number) => volume.organ[v] !== OUTSIDE && volume.material[v] !== AIR;
export const organAt = (volume: Volume, v: number): OrganId | null => (volume.organ[v] === OUTSIDE ? null : ORGAN_IDS[volume.organ[v]]);
