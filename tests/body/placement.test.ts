import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { pieces, pelvis, woman } from '../../scripts/body/read.ts';
import { cutLayer, OUTSIDE, readAnatomy, type Layer } from '../../src/body/model/anatomy.ts';
import { organIndex } from '../../src/body/model/organs.ts';
import { applyPreset, readPresets } from '../../src/body/model/presets.ts';
import { readPancreas } from '../../src/body/rendering/organDetail.ts';

const maleFile = (name: string) => {
  const data = gunzipSync(readFileSync(new URL('../../src/body/data/male/' + name + '.bin', import.meta.url)));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
};

it('places both lower renal poles below rib 12 near L3, with the right lower', () => {
  const parts = [...pieces('female', 'organs'), ...pieces('female', 'skeleton')];
  const heights = (title: string) => parts.find(p => p.title === title)!.positions.filter((_, i) => i % 3 === 2);
  const lumbar = heights('Third lumbar vertebra');
  const poles = ['Left', 'Right'].map(side => {
    const kidney = heights(side + ' kidney');
    const low = Math.min(...kidney);
    const rib = Math.min(...heights(side + ' twelfth rib'));
    expect(low).toBeLessThan(rib - 1);
    expect(low).toBeGreaterThan(Math.min(...lumbar) - 1);
    expect(low).toBeLessThan(Math.max(...lumbar));
    expect(Math.max(...kidney)).toBeGreaterThan(rib);
    return low;
  });
  expect(poles[1]).toBeLessThan(poles[0]);
});

it.each([0, 1])('aligns the five distal vessels with the male CT grid at pose %i', t => {
  const presets = readPresets(maleFile('presets'));
  const anatomy = t ? readAnatomy(maleFile('tissues-erect'), 'male') : pelvis;
  const vessels = pieces('male', 'vessels');
  const cuts = new Map<number, Layer>();
  const distal = vessels.filter(p => p.title.endsWith('of penis'));
  expect(distal).toHaveLength(5);
  expect(vessels.filter(p => p.title.includes('internal pudendal'))).toHaveLength(4);
  for (const piece of distal) {
    const points = piece.positions.slice();
    expect(applyPreset(presets, 'vessels', vessels.indexOf(piece), t, piece.positions, points, null)).toBe(true);
    let matched = 0;
    let inside = 0;
    for (let i = 0; i < points.length; i += 3) {
      const [x,y,z] = points.subarray(i,i+3);
      const k = Math.floor((z - anatomy.z0) / anatomy.dz);
      if (!cuts.has(k)) cuts.set(k, cutLayer({ anatomy }, z));
      const l = cuts.get(k)!;
      const v = Math.floor((y-l.y0)/l.d)*l.nx + Math.floor((x-l.x0)/l.d);
      if (l.organ[v] !== OUTSIDE && l.organ[v] !== undefined) inside++;
      // The radius is comparable to one voxel. Check adjacent cells too.
      if ([0,1,-1,l.nx,-l.nx].some(d => l.organ[v+d] === organIndex(piece.organ))) matched++;
    }
    expect(inside * 3 / points.length, piece.title).toBeGreaterThan(.99);
    expect(matched * 3 / points.length, piece.title).toBeGreaterThan(.5);
  }
});

it('keeps the distal branches joined to the pudendal trunks through every pose', () => {
  const presets = readPresets(maleFile('presets'));
  const vessels = pieces('male', 'vessels');
  for (const side of ['Left', 'Right']) {
    for (const branch of [side + ' deep artery of penis', side + ' dorsal artery of penis', 'Deep dorsal vein of penis']) {
      const i = vessels.findIndex(p => p.title === branch);
      const parent = side + ' internal pudendal ' + (branch.includes('vein') ? 'vein' : 'artery');
      const trunk = vessels.find(p => p.title === parent)!.positions;
      const base = vessels[i].positions;
      for (let step = 0; step < presets.steps; step++) {
        const p = base.slice();
        applyPreset(presets, 'vessels', i, step / (presets.steps - 1), base, p, null);
        let joined = false;
        for (let j = 0; !joined && j < p.length; j += 3) {
          if (p[j + 1] < -9.5) continue;
          for (let k = 0; k < trunk.length; k += 3) {
            if (Math.hypot(p[j]-trunk[k], p[j+1]-trunk[k+1], p[j+2]-trunk[k+2]) < .08) {
              joined = true;
              break;
            }
          }
        }
        expect(joined, branch + ' step ' + step).toBe(true);
      }
    }
  }
});

it('keeps the fitted female pancreas and its three maps aligned with the segmented grid', () => {
  const data = gunzipSync(readFileSync(new URL('../../src/body/data/female/pancreas-detail.bin', import.meta.url)));
  const {positions, faces, images} = readPancreas(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength) as ArrayBuffer);
  expect(images.every(image => image.size > 0)).toBe(true);
  expect(faces.every(i => i < positions.length / 3)).toBe(true);
  expect(pieces('female', 'organs').some(piece => piece.title === 'Pancreatic duct')).toBe(true);
  const cuts = new Map<number, Layer>();
  const counts = new Map<number, number>();
  function check(x: number, y: number, z: number) {
    const k = Math.floor((z - woman.z0) / woman.dz);
    if (!cuts.has(k)) cuts.set(k, cutLayer({anatomy: woman}, z));
    const l = cuts.get(k)!;
    const label = l.organ[Math.floor((y-l.y0)/l.d)*l.nx + Math.floor((x-l.x0)/l.d)];
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  for (let i = 0; i < positions.length; i += 3) check(positions[i],positions[i+1],positions[i+2]);
  for (let i = 0; i < faces.length; i += 3) {
    const center = (j: number) => (positions[3*faces[i]+j]+positions[3*faces[i+1]+j]+positions[3*faces[i+2]+j])/3;
    check(center(0),center(1),center(2));
  }
  expect(counts.get(organIndex('pancreas'))).toBeGreaterThan(.95*(positions.length+faces.length)/3);
  // Blood supply may cross the surface. Adjacent organs must not.
  const allowed = new Set([organIndex('pancreas'), organIndex('arteries'), organIndex('veins')]);
  expect([...counts.keys()].filter(label => !allowed.has(label))).toEqual([]);
  expect(counts.has(OUTSIDE)).toBe(false);
});
