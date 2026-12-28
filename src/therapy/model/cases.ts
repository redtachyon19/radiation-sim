import { OUTSIDE, TUMORS, type Anatomy } from '../../body/model/anatomy.ts';
import { AIR, materialIndex } from '../../body/model/materials.ts';
import { ORGAN_IDS, organIndex, type OrganId } from '../../body/model/organs.ts';
import { voxelize, type Grid, type Volume } from '../../body/model/voxels.ts';
import type { Beam, Modality, Vec3 } from './beam.ts';

export type CaseId = 'lung' | 'brain' | 'prostate' | 'water';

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

export const CASES: TreatmentCase[] = [
  {
    id: 'lung', name: 'Lung', note: 'A solid tumor surrounded by air-filled tissue that hardly slows the beam.',
    prescription: 60, target: 'tumor', isocenter: [...TUMORS.lung.center], halfHeight: 8,
    watch: ['lungs', 'heart', 'cord', 'esophagus'], beams: { photon: at(200, 260, 320), proton: at(200, 270) },
  },
  {
    id: 'brain', name: 'Brain', note: 'A tumor near the front of the brain, with the brainstem and eyes nearby.',
    prescription: 54, target: 'tumor', isocenter: [...TUMORS.brain.center], halfHeight: 8,
    watch: ['brain', 'brainstem', 'eyes'], beams: { photon: at(50, 110, 350), proton: at(50, 110) },
  },
  {
    id: 'prostate', name: 'Prostate', note: 'A deep target between the bladder and the rectum.',
    prescription: 78, target: 'prostate', isocenter: [-0.1, 1.6, 79.6], halfHeight: 9.6,
    watch: ['rectum', 'bladder', 'femurs', 'testes'], beams: { photon: at(90, 270, 0, 180), proton: at(90, 270) },
  },
  {
    id: 'water', name: 'Water tank', note: 'A cube of water, the standard way to measure a beam. The target is a block in the middle.',
    prescription: 2, target: 'tumor', isocenter: [0, 0, 0], halfHeight: 15,
    watch: ['tank'], beams: { photon: at(0), proton: at(0) },
  },
];
export const caseById = (id: CaseId) => CASES.find((c) => c.id === id)!;

export const tumorSite = (id: CaseId) => (id === 'lung' || id === 'brain' ? id : null);

export const VOXEL = 0.4;

export interface Patient { case: TreatmentCase; volume: Volume; target: Uint32Array; structures: { id: OrganId; voxels: Uint32Array }[] }

const select = (volume: Volume, organ: number) =>
  Uint32Array.from([...volume.organ.keys()].filter((v) => volume.organ[v] === organ && volume.material[v] !== AIR));

export function buildPatient(anatomy: Anatomy, id: CaseId, d = VOXEL): Patient {
  const c = caseById(id);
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
    const nz = Math.round((2 * c.halfHeight) / d);
    const grid: Grid = {
      nx: Math.round(48 / d), ny: Math.round(28 / d), nz, d, x0: -24, y0: -14, z0: c.isocenter[2] - c.halfHeight,
    };
    volume = voxelize({ anatomy, tumor: tumorSite(id) }, grid);
  }
  const structure = (organ: OrganId) => ({ id: organ, voxels: select(volume, organIndex(organ)) });
  return { case: c, volume, target: structure(c.target).voxels, structures: [structure(c.target), ...c.watch.map(structure)] };
}

export const isInside = (volume: Volume, v: number) => volume.organ[v] !== OUTSIDE && volume.material[v] !== AIR;
export const organAt = (volume: Volume, v: number): OrganId | null => (volume.organ[v] === OUTSIDE ? null : ORGAN_IDS[volume.organ[v]]);
