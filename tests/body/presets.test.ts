import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { pieces } from '../../scripts/body/read.ts';
import { applyPreset, readPresets } from '../../src/body/model/presets.ts';

const data = gunzipSync(readFileSync(new URL('../../src/body/data/male/presets.bin', import.meta.url)));
const presets = readPresets(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
const skin = pieces('male', 'skin');
const part = skin.findIndex((p) => p.texture === 'groin');
const at = (t: number) => {
  const { positions, normals } = skin[part];
  const [moved, turned] = [positions.slice(), normals!.slice()];
  expect(applyPreset(presets, 'skin', part, t, positions, moved, turned)).toBe(true);
  return moved;
};
const farthest = (a: Float32Array, b: Float32Array) => {
  let most = 0;
  for (let i = 0; i < a.length; i += 3) most = Math.max(most, Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]));
  return most;
};

describe('the two resting presets', () => {
  it('starts from the body that the CT scan uses', () => {
    if (presets.scanned) expect(farthest(at(0), skin[part].positions)).toBeLessThan(0.01);
  });
  it('changes smoothly from one to the other', () => {
    const whole = farthest(at(0), at(1));
    for (let k = 0; k < 20; k++) expect(farthest(at(k / 20), at((k + 1) / 20))).toBeLessThanOrEqual(whole * 0.15 + 0.01);
  });
  it('leaves the other parts of the body alone', () => {
    const legs = skin.findIndex((p) => p.texture === 'legs');
    expect(applyPreset(presets, 'skin', legs, 1, skin[legs].positions, skin[legs].positions.slice(), null)).toBe(false);
  });
});
