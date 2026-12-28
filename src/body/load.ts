import muscles from './data/male/muscles.bin?url';
import organs from './data/male/organs.bin?url';
import shorts from './data/male/shorts.bin?url';
import skeleton from './data/male/skeleton.bin?url';
import skin from './data/male/skin.bin?url';
import tissues from './data/male/tissues.bin?url';
import vessels from './data/male/vessels.bin?url';
import { readAnatomy, type Anatomy } from './model/anatomy.ts';
import { readLayer, type LayerName, type Piece } from './model/layers.ts';

const LAYERS: Record<LayerName, string> = { skin, shorts, muscles, skeleton, organs, vessels };

async function unpack(url: string): Promise<ArrayBuffer> {
  const reply = await fetch(url);
  if (!reply.ok || !reply.body) throw new Error(`Could not load ${url}`);
  return new Response(reply.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

let anatomy: Promise<Anatomy> | null = null;
const layers = new Map<LayerName, Promise<Piece[]>>();

export function loadAnatomy(): Promise<Anatomy> {
  anatomy ??= unpack(tissues).then(readAnatomy).catch((e) => { anatomy = null; throw e; });
  return anatomy;
}

export function loadLayer(name: LayerName): Promise<Piece[]> {
  let found = layers.get(name);
  if (!found) {
    found = unpack(LAYERS[name]).then(readLayer).catch((e) => { layers.delete(name); throw e; });
    layers.set(name, found);
  }
  return found;
}
