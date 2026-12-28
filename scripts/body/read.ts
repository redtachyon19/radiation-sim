import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { readAnatomy, type Sex } from '../../src/body/model/anatomy.ts';
import { readLayer, type LayerName } from '../../src/body/model/layers.ts';

const open = (sex: Sex, name: string): ArrayBuffer => {
  const data = gunzipSync(readFileSync(new URL(`../../src/body/data/${sex}/${name}.bin`, import.meta.url)));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
};

export const anatomy = readAnatomy(open('male', 'tissues'), 'male');
export const female = readAnatomy(open('female', 'tissues'), 'female');
export const pieces = (sex: Sex, name: LayerName) => readLayer(open(sex, name));
