import { describe, expect, it } from 'vitest';
import { pelvis, pieces, woman } from '../../scripts/body/read.ts';
import { EXTENT, HALF_WIDTH, OUTSIDE, cutLayer, measure, tumorOf, type Layer } from '../../src/body/model/anatomy.ts';
import { AIR, MATERIALS, WATER, linearAttenuationKev, materialIndex } from '../../src/body/model/materials.ts';
import { surface } from '../../src/body/model/mesh.ts';
import { ORGANS, ORGAN_IDS, belongsTo, organIndex, type OrganId } from '../../src/body/model/organs.ts';
import { voxelize } from '../../src/body/model/voxels.ts';
import { GEOMETRY, hipHeight } from '../../src/ct/model/settings.ts';

const at = (l: Layer, x: number, y: number) => Math.floor((y - l.y0) / l.d) * l.nx + Math.floor((x - l.x0) / l.d);
const count = (l: Layer, id: OrganId) => l.organ.reduce((n, o) => n + (o === organIndex(id) ? 1 : 0), 0);

describe('materials', () => {
  it('match published NIST attenuation values', () => {
    expect(linearAttenuationKev(WATER, 60)).toBeCloseTo(0.2059, 3);
    expect(linearAttenuationKev(MATERIALS[materialIndex('bone')], 60) / 1.92).toBeCloseTo(0.3148, 3);
  });
});

describe.each([woman, pelvis])('$sex tissue grid', (anatomy) => {
  const { sex } = anatomy;
  const [bottom, top] = EXTENT[sex];
  const { volume, mass } = measure(anatomy);
  it('contains every organ of its own sex and none of the other', () => {
    for (const id of ORGAN_IDS) {
      if (['tumor', 'tank', 'hair'].includes(id)) continue;
      if (belongsTo(id, sex)) expect(volume[organIndex(id)], id).toBeGreaterThan(3);
      else expect(volume[organIndex(id)], id).toBe(0);
    }
  });
  it('has a plausible height and weight', () => {
    const total = mass.reduce((a, b) => a + b, 0) / 1000;
    const [low, high] = sex === 'male' ? [15, 28] : [50, 65];
    expect(total).toBeGreaterThan(low);
    expect(total).toBeLessThan(high);
    expect(Math.abs(anatomy.z0 - bottom)).toBeLessThan(0.5);
    expect(Math.abs(anatomy.z0 + anatomy.nz * anatomy.dz - top)).toBeLessThan(0.5);
  });
  type Range = [OrganId, number, number];
  const expected: Range[] = sex === 'male' ? [['prostate', 10, 40], ['testes', 12, 50], ['bladder', 40, 400], ['rectum', 30, 150], ['pelvis', 400, 1200]] : [
    ['brain', 1050, 1500], ['lungs', 1900, 4500], ['liver', 1100, 2000], ['kidneys', 180, 400], ['heart', 400, 900], ['bladder', 40, 400], ['muscle', 16000, 32000], ['cord', 20, 80],
    ['uterus', 25, 100], ['cervix', 5, 30], ['ovaries', 3, 20], ['breasts', 60, 300],
  ];
  it.each(expected)(
    'gives the %s a plausible adult volume', (id, low, high) => {
      expect(volume[organIndex(id)]).toBeGreaterThan(low);
      expect(volume[organIndex(id)]).toBeLessThan(high);
    });
  it('puts skin around every slice and leaves no hole inside', () => {
    for (let z = bottom + 2; z < top - 1; z += 6.3) {
      const l = cutLayer({ anatomy, arms: true }, z);
      const reached = new Uint8Array(l.organ.length);
      const queue = [0];
      reached[0] = 1;
      while (queue.length) {
        const v = queue.pop()!;
        for (const w of [v - 1, v + 1, v - l.nx, v + l.nx]) {
          if (w < 0 || w >= reached.length || reached[w] || l.organ[w] !== OUTSIDE) continue;
          reached[w] = 1;
          queue.push(w);
        }
      }
      expect(l.organ.every((o, v) => o !== OUTSIDE || reached[v] === 1), `hole at ${z}`).toBe(true);
      l.organ.forEach((o, v) => {
        if (o === OUTSIDE || !reached[v - 1]) return;
        expect(['skin', 'eyes'], `edge at ${z}`).toContain(ORGAN_IDS[o]);
      });
    }
  });
  it('changes smoothly from slice to slice', { timeout: 30_000 }, () => {
    const area = Array.from({ length: anatomy.nz }, (_, k) => cutLayer({ anatomy, arms: true }, anatomy.z0 + (k + 0.5) * anatomy.dz).organ.reduce((n, o) => n + (o === OUTSIDE ? 0 : 1), 0));
    for (let k = sex === 'male' ? 1 : 45; k < area.length - 15; k++) {
      const around = (area[k - 1] + area[k + 1]) / 2;
      expect(Math.abs(area[k] - around) / around, `slice ${k}`).toBeLessThan(0.05);
    }
  });
  it.runIf(sex === 'female')('takes away nothing but the arms', () => {
    const removed = new Set<OrganId>();
    for (let z = 60.1; z < 145; z += 1) {
      const raised = cutLayer({ anatomy }, z);
      cutLayer({ anatomy, arms: true }, z).organ.forEach((o, v) => { if (o !== OUTSIDE && raised.organ[v] === OUTSIDE) removed.add(ORGAN_IDS[o]); });
    }
    expect(removed.has('arms')).toBe(true);
    for (const id of removed) expect(['arms', 'muscle', 'fat', 'skin', 'arteries', 'veins', 'nerves', 'lymph', 'ligaments', 'cartilage', 'ribs']).toContain(id);
  });
  it.runIf(sex === 'female')('raises the arms unless asked not to', () => {
    const down = cutLayer({ anatomy, arms: true }, 100);
    const raised = cutLayer({ anatomy }, 100);
    expect(count(down, 'arms')).toBeGreaterThan(100);
    expect(count(raised, 'arms')).toBe(0);
    expect(count(raised, 'spine')).toBe(count(down, 'spine'));
  });
  it('fits inside the scanner at every height', () => {
    for (let z = bottom + 1; z < top; z += 1) {
      const l = cutLayer({ anatomy }, z);
      l.organ.forEach((o, v) => {
        if (o === OUTSIDE) return;
        const r = Math.hypot(l.x0 + ((v % l.nx) + 0.5) * l.d, l.y0 + (Math.floor(v / l.nx) + 0.5) * l.d);
        if (r > GEOMETRY.fieldOfView / 2) throw new Error(`outside the scanner at ${z}`);
      });
    }
  });
  it.runIf(sex === 'female')('places each tumor inside its organ', () => {
    for (const [site, home] of [['brain', 'brain'], ['lung', 'lungs'], ['breast', 'breasts']] as const) {
      const [x, y, z] = tumorOf(sex, site).center;
      const before = cutLayer({ anatomy }, z);
      const after = cutLayer({ anatomy, tumor: site }, z);
      expect(ORGAN_IDS[before.organ[at(before, x, y)]]).toBe(home);
      expect(ORGAN_IDS[after.organ[at(after, x, y)]]).toBe('tumor');
    }
  });
  it('puts the titanium hip in the left thigh bone', () => {
    const metal = materialIndex('titanium');
    const before = cutLayer({ anatomy }, hipHeight(sex));
    const after = cutLayer({ anatomy, implant: true }, hipHeight(sex));
    const changed = [...after.material.keys()].filter((v) => after.material[v] === metal);
    expect(changed.length).toBeGreaterThan(500);
    const inBone = changed.filter((v) => ['femurs', 'pelvis'].includes(ORGAN_IDS[before.organ[v]])).length;
    expect(inBone / changed.length).toBeGreaterThan(0.85);
  });
});

describe('coarse grid', () => {
  const anatomy = woman;
  const grid = { nx: 120, ny: 70, nz: 40, d: 0.4, x0: -24, y0: -14, z0: 126 };
  const coarse = voxelize({ anatomy }, grid);
  it('keeps the size of an organ', () => {
    let fine = 0;
    for (let k = 0; k < 80; k++) fine += count(cutLayer({ anatomy }, 126 + (k + 0.5) * 0.2), 'lungs') * 0.2 * anatomy.d ** 2;
    const rough = coarse.organ.reduce((n, o) => n + (o === organIndex('lungs') ? 1 : 0), 0) * 0.064;
    expect(rough / fine).toBeGreaterThan(0.95);
    expect(rough / fine).toBeLessThan(1.05);
  });
  it('marks everything outside the body as air', () => {
    coarse.organ.forEach((o, v) => { if (o === OUTSIDE && coarse.material[v] !== AIR) throw new Error('matter outside the body'); });
  });
});

describe('surfaces', () => {
  it.each((['female', 'male'] as const).flatMap((sex) => (['skin', 'fat', 'muscles', 'skeleton', 'organs', 'vessels'] as const).map((name) => [sex, name] as const)))('of the %s %s belong to known organs and fit the body', (sex, name) => {
    const all = pieces(sex, name);
    const [bottom, top] = EXTENT[sex];
    expect(all.length).toBeGreaterThan(0);
    for (const p of all) {
      expect(ORGANS[p.organ], p.organ).toBeDefined();
      expect(belongsTo(p.organ, sex), p.title).toBe(true);
      expect(p.indices.length % 3).toBe(0);
      expect(p.indices.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(p.positions.length / 3);
      const above = p.organ === 'hair' ? 12 : 4;
      expect(p.positions.every((q, i) => (i % 3 === 2 ? q > bottom - 1 && q < top + above : Math.abs(q) < HALF_WIDTH + 1))).toBe(true);
    }
  });
  it.each([[woman, 'Liver', 'liver'], [pelvis, 'Prostate', 'prostate']] as const)('line up with the tissue grid: $1', (anatomy, title, id) => {
    const part = pieces(anatomy.sex, 'organs').find((p) => p.title === title)!;
    let [match, n] = [0, 0];
    for (let i = 0; i < part.positions.length; i += 15) {
      const [x, y, z] = part.positions.subarray(i, i + 3);
      const l = cutLayer({ anatomy }, z);
      const near = [-2, -1, 0, 1, 2].flatMap((a) => [-2, -1, 0, 1, 2].map((b) => l.organ[at(l, x, y) + a + b * l.nx]));
      if (near.some((o) => ['veins', 'gallbladder', 'arteries', 'stomach', 'kidneys', 'bladder', 'reproductive'].includes(ORGAN_IDS[o]))) continue;
      n++;
      if (near.includes(organIndex(id))) match++;
    }
    expect(match / n).toBeGreaterThan(0.94);
  });
  it('are closed when built from a field', () => {
    const n = 20;
    const field = Float32Array.from({ length: n ** 3 }, (_, v) => Math.hypot((v % n) - 9.5, (Math.floor(v / n) % n) - 9.5, Math.floor(v / n / n) - 9.5) - 6);
    const { indices } = surface(field, [n, n, n], 1, [0, 0, 0]);
    const edges = new Set<string>();
    for (let i = 0; i < indices.length; i += 3) for (let k = 0; k < 3; k++) edges.add(`${indices[i + k]}:${indices[i + ((k + 1) % 3)]}`);
    expect(indices.length).toBeGreaterThan(300);
    for (const key of edges) expect(edges.has(key.split(':').reverse().join(':'))).toBe(true);
  });
});
