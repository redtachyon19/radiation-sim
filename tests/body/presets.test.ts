import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { loadAnatomy } from '../../src/body/load.ts';
import { runScan } from '../../src/ct/model/scan.ts';
import { DEFAULT_SCAN } from '../../src/ct/model/settings.ts';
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

describe('the Flaccid and Erect presets', () => {
  it('starts from the Flaccid base mesh', () => {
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

it('loads separate male CT grids and reconstructs both at the same height', async () => {
  const fetchGrid = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const file = String(url).split('/').pop()!;
    const data = readFileSync(new URL('../../src/body/data/male/' + file, import.meta.url));
    return new Response(new Uint8Array(data));
  });
  try {
    const baseline = await loadAnatomy('male', 'flaccid');
    const other = await loadAnatomy('male', 'erect');
    expect(await loadAnatomy('male')).toBe(baseline);
    expect(other).not.toBe(baseline);
    expect(fetchGrid).toHaveBeenCalledTimes(2);
    const images = [baseline, other].map((anatomy) => {
      const scan = runScan(anatomy, { ...DEFAULT_SCAN, z: 88.9, views: 36 }, 1);
      let frame = scan.next();
      while (!frame.done) frame = scan.next();
      expect(frame.value.hounsfield.every(Number.isFinite)).toBe(true);
      return frame.value.truth.hounsfield;
    });
    expect(images[0].some((pixel, i) => Math.abs(pixel - images[1][i]) > 500)).toBe(true);
  } finally {
    fetchGrid.mockRestore();
  }
});
