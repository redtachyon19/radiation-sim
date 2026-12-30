import { mkdirSync, writeFileSync } from 'node:fs';
import { DEFAULT_SCAN, GEOMETRY } from '../../src/ct/model/settings.ts';
import { woman as anatomy } from '../body/read.ts';
import { backproject, createFilter } from '../../src/ct/model/fbp.ts';
import { createScanner, viewAngle } from '../../src/ct/model/scanner.ts';
import { singleEnergy } from '../../src/ct/model/spectrum.ts';
import { trueImage } from '../../src/ct/model/image.ts';
import { bodySlice } from '../../src/ct/model/trace.ts';

const VIEWS = 720;
const SIZE = 256;
const FINE = 3;
const dir = new URL('../../.cache/ct/', import.meta.url);
mkdirSync(dir, { recursive: true });
const slice = bodySlice({ anatomy, tumor: 'lung' }, DEFAULT_SCAN.z);
const scan = createScanner(slice, singleEnergy(65), { views: VIEWS, mas: 200, noise: false, waterCorrection: false });
const filter = createFilter('shepp-logan');
const fine = new Float32Array((FINE * SIZE) ** 2);
const rows = Array.from({ length: VIEWS }, (_, v) => {
  const { line } = scan(v);
  backproject(fine, FINE * SIZE, filter(line), viewAngle(v, VIEWS), VIEWS);
  return line;
});
const image = new Float32Array(SIZE * SIZE);
fine.forEach((v, k) => {
  const [i, j] = [k % (FINE * SIZE), Math.floor(k / (FINE * SIZE))].map((q) => Math.floor(q / FINE));
  image[j * SIZE + i] += v / FINE ** 2;
});
const save = (name: string, data: Float32Array[]) => writeFileSync(new URL(name, dir), Buffer.concat(data.map((d) => Buffer.from(d.buffer, d.byteOffset, d.byteLength))));
save('sinogram.f32', rows);
save('image.f32', [image]);
save('truth.f32', [trueImage(slice, SIZE, 65).hounsfield]);
writeFileSync(new URL('geometry.json', dir), JSON.stringify({ ...GEOMETRY, views: VIEWS, size: SIZE }));
