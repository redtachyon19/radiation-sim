import { expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { pieces } from '../../scripts/body/read.ts';
import { isBone, sampleFor } from '../../src/body/rendering/tissueMaps.ts';

const all = (['female', 'male'] as const).flatMap(sex =>
  (['organs','skeleton','skin','muscles','fat','vessels'] as const).flatMap(layer => pieces(sex, layer)));

it('provides a file for every assigned tissue and leaves existing UV materials alone', () => {
  const files = new Set(readdirSync(new URL('../../src/body/data/organ-textures/', import.meta.url)));
  const used = new Set<string>();
  for (const piece of all) {
    const sample = sampleFor(piece);
    if (piece.texture) expect(sample).toBeUndefined();
    if (!sample) continue;
    used.add(sample[0] + '.jpg');
    expect(sample[1]).toBeGreaterThan(0);
    expect(sample[2]).toBeLessThanOrEqual(1);
  }
  expect(new Set([...used,'titanium.jpg'])).toEqual(files);
});

it('excludes teeth, intervertebral discs and joint tissue from titanium', () => {
  const protectedParts = all.filter(p => p.organ==='ligaments' || p.organ==='cartilage' || /tooth|intervertebral dis[ck]/i.test(p.title));
  expect(protectedParts.length).toBeGreaterThan(150);
  expect(protectedParts.some(p => isBone(p.organ,p.title))).toBe(false);
  expect(isBone('eyes','Right incus')).toBe(true);
  expect(isBone('eyes','Left retina')).toBe(false);
  for (const sex of ['female','male'] as const) {
    const skeleton = pieces(sex,'skeleton');
    expect(skeleton.some(p => isBone(p.organ,p.title))).toBe(true);
    expect(skeleton.filter(p => isBone(p.organ,p.title)).every(p => sampleFor(p)?.[0] === 'bone')).toBe(true);
  }
});
