import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { readAnatomy } from '../../src/body/model/anatomy.ts';
import { readLayer, type LayerName } from '../../src/body/model/layers.ts';

const open = (name: string): ArrayBuffer => {
  const data = gunzipSync(readFileSync(new URL(`../../src/body/data/male/${name}.bin`, import.meta.url)));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
};

export const anatomy = readAnatomy(open('tissues'));
export const pieces = (name: LayerName) => readLayer(open(name));
