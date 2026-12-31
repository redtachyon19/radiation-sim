import femaleFat from './data/female/fat.bin?url';
import femaleMuscles from './data/female/muscles.bin?url';
import femaleOrgans from './data/female/organs.bin?url';
import femaleSkeleton from './data/female/skeleton.bin?url';
import femaleSkin from './data/female/skin.bin?url';
import femaleTissues from './data/female/tissues.bin?url';
import femaleVessels from './data/female/vessels.bin?url';
import lightFat from './data/female/light-fat.bin?url';
import lightMuscles from './data/female/light-muscles.bin?url';
import lightOrgans from './data/female/light-organs.bin?url';
import lightSkeleton from './data/female/light-skeleton.bin?url';
import lightSkin from './data/female/light-skin.bin?url';
import lightVessels from './data/female/light-vessels.bin?url';
import maleFat from './data/male/fat.bin?url';
import maleMuscles from './data/male/muscles.bin?url';
import maleOrgans from './data/male/organs.bin?url';
import malePresets from './data/male/presets.bin?url';
import maleSkeleton from './data/male/skeleton.bin?url';
import maleSkin from './data/male/skin.bin?url';
import type { PelvisState } from './model/presets.ts';
import erectTissues from './data/male/tissues-erect.bin?url';
import maleTissues from './data/male/tissues.bin?url';
import maleVessels from './data/male/vessels.bin?url';
import { readAnatomy, type Anatomy, type Sex } from './model/anatomy.ts';
import { readLayer, type LayerName, type Piece } from './model/layers.ts';
import { readPresets, type Presets } from './model/presets.ts';

const FILES: Record<Sex, Record<LayerName | 'tissues', string>> = {
  male: { skin: maleSkin, fat: maleFat, muscles: maleMuscles, skeleton: maleSkeleton, organs: maleOrgans, vessels: maleVessels, tissues: maleTissues },
  female: { skin: femaleSkin, fat: femaleFat, muscles: femaleMuscles, skeleton: femaleSkeleton, organs: femaleOrgans, vessels: femaleVessels, tissues: femaleTissues },
};

/** The same layers with fewer triangles, made by light.py. The man's are small enough as they are. */
const LIGHT: Record<Sex, Record<LayerName, string>> = {
  male: FILES.male,
  female: { skin: lightSkin, fat: lightFat, muscles: lightMuscles, skeleton: lightSkeleton, organs: lightOrgans, vessels: lightVessels },
};

async function unpack(url: string): Promise<ArrayBuffer> {
  const reply = await fetch(url);
  if (!reply.ok || !reply.body) throw new Error(`Could not load ${url}`);
  return new Response(reply.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

function remember<T>(cache: Map<string, Promise<T>>, url: string, read: (b: ArrayBuffer) => T): Promise<T> {
  let found = cache.get(url);
  if (!found) {
    found = unpack(url).then(read).catch((e) => { cache.delete(url); throw e; });
    cache.set(url, found);
  }
  return found;
}

const bodies = new Map<string, Promise<Anatomy>>();
const layers = new Map<string, Promise<Piece[]>>();

export const loadAnatomy = (sex: Sex, pelvis: PelvisState = 'flaccid') => {
  const url = sex === 'male' && pelvis === 'erect' ? erectTissues : FILES[sex].tissues;
  return remember(bodies, url, (b) => readAnatomy(b, sex));
};
export const loadLayer = (sex: Sex, name: LayerName, light = false) => remember(layers, (light ? LIGHT : FILES)[sex][name], readLayer);

const presets = new Map<string, Promise<Presets>>();
/** The change between the Flaccid and Erect presets of the man. */
export const loadPresets = () => remember(presets, malePresets, readPresets);
