import { readFileSync } from 'node:fs';
import { facialRig } from './face-rig.js';

const data = JSON.parse(readFileSync(new URL('face-data.json', import.meta.url)));
const preset = JSON.parse(readFileSync(0, 'utf8'));
const inputs = new Map();
for (const [index, value] of preset) {
  const key = data.keys[index];
  if (!key || !Number.isInteger(index) || !Number.isFinite(value) ||
      value < Math.min(0,key[3]) || value > Math.max(100,key[4])) throw Error('Invalid face preset');
  inputs.set(key[2], value/100);
}
const rig = facialRig(data);
rig.pose(inputs);
for (const {p,ref,tex} of data.parts) {
  if (!ref.length || tex === 'cornea') continue;
  const result = new Float64Array(p.length);
  rig.skin(p,ref,result);
  for (let i=0; i<p.length; i++) result[i] -= p[i];
  process.stdout.write(Buffer.from(result.buffer));
}
