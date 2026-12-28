import data from './materials.json' with { type: 'json' };

export type MaterialName = keyof typeof data.materials;

export interface Material {
  density: number;
  electronsPerGram: number;
  excitationEv: number;
  radiationLength: number;
  kv: number[];
  photo: number[];
  compton: number[];
  pair: number[];
}

export const MATERIAL_NAMES = Object.keys(data.materials) as MaterialName[];
export const MATERIALS = MATERIAL_NAMES.map((name) => data.materials[name] as Material);
export const WATER = data.materials.water as Material;
export const FILTERS = data.filters;
export const CT_KEV = data.kev;
export const MV_MEV = data.mev;
export const ELECTRON_STOPPING_WATER = data.electronStoppingWater;

export const materialIndex = (name: MaterialName) => MATERIAL_NAMES.indexOf(name);
export const AIR = materialIndex('air');

export const relativeElectronDensity = MATERIALS.map(
  (m) => (m.density * m.electronsPerGram) / (WATER.density * WATER.electronsPerGram),
);

const logStep = Math.log(MV_MEV[1] / MV_MEV[0]);

export function interpolateMev(table: ArrayLike<number>, mev: number): number {
  const x = Math.max(0, Math.min(MV_MEV.length - 1.000001, Math.log(mev / MV_MEV[0]) / logStep));
  const i = Math.floor(x);
  return table[i] + (x - i) * (table[i + 1] - table[i]);
}

export function linearAttenuationKev(material: Material, kev: number): number {
  const x = Math.max(0, Math.min(CT_KEV.length - 1.000001, kev - CT_KEV[0]));
  const i = Math.floor(x);
  return material.density * (material.kv[i] + (x - i) * (material.kv[i + 1] - material.kv[i]));
}
