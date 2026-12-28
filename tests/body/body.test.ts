import { describe, expect, it } from 'vitest';
import { anatomy, pieces } from '../../scripts/body/read.ts';
import { BODY, OUTSIDE, TUMORS, cutLayer, measure, type Layer } from '../../src/body/model/anatomy.ts';
import { AIR, MATERIALS, WATER, linearAttenuationKev, materialIndex } from '../../src/body/model/materials.ts';
import { surface } from '../../src/body/model/mesh.ts';
import { ORGANS, ORGAN_IDS, organIndex, type OrganId } from '../../src/body/model/organs.ts';
import { voxelize } from '../../src/body/model/voxels.ts';
import { GEOMETRY } from '../../src/ct/model/settings.ts';

const { volume, mass } = measure(anatomy);
const at = (l: Layer, x: number, y: number) => Math.floor((y - l.y0) / l.d) * l.nx + Math.floor((x - l.x0) / l.d);
const count = (l: Layer, id: OrganId) => l.organ.reduce((n, o) => n + (o === organIndex(id) ? 1 : 0), 0);

describe('materials', () => {
  it('match published NIST attenuation values', () => {
    expect(linearAttenuationKev(WATER, 60)).toBeCloseTo(0.2059, 3);
    expect(linearAttenuationKev(MATERIALS[materialIndex('bone')], 60) / 1.92).toBeCloseTo(0.3148, 3);
  });
});

describe('tissue grid', () => {
  it('contains every organ', () => {
    for (const id of ORGAN_IDS) if (!['tumor', 'tank', 'hair', 'shorts'].includes(id)) expect(volume[organIndex(id)], id).toBeGreaterThan(5);
  });
  it('weighs as much as a grown man', () => {
    const total = mass.reduce((a, b) => a + b, 0) / 1000;
    expect(total).toBeGreaterThan(60);
    expect(total).toBeLessThan(75);
  });
  it.each([['brain', 1100, 1500], ['lungs', 2500, 4500], ['liver', 1200, 2000], ['kidneys', 180, 400], ['heart', 450, 900], ['bladder', 80, 400], ['prostate', 10, 40], ['muscle', 18000, 32000], ['cord', 20, 80]] as const)(
    'gives the %s a plausible adult volume', (id, low, high) => {
      expect(volume[organIndex(id)]).toBeGreaterThan(low);
      expect(volume[organIndex(id)]).toBeLessThan(high);
    });
  it('puts skin around every slice and leaves no hole inside', () => {
    for (let z = 2; z < BODY.top - 1; z += 6.3) {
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
  it('changes smoothly from slice to slice', () => {
    const area = Array.from({ length: anatomy.nz }, (_, k) => cutLayer({ anatomy, arms: true }, anatomy.z0 + (k + 0.5) * anatomy.dz).organ.reduce((n, o) => n + (o === OUTSIDE ? 0 : 1), 0));
    for (let k = 45; k < area.length - 15; k++) {
      const around = (area[k - 1] + area[k + 1]) / 2;
      expect(Math.abs(area[k] - around) / around, `slice ${k}`).toBeLessThan(0.05);
    }
  });
  it('takes away nothing but the arms', () => {
    const removed = new Set<OrganId>();
    for (let z = 60.1; z < 145; z += 1) {
      const raised = cutLayer({ anatomy }, z);
      cutLayer({ anatomy, arms: true }, z).organ.forEach((o, v) => { if (o !== OUTSIDE && raised.organ[v] === OUTSIDE) removed.add(ORGAN_IDS[o]); });
    }
    expect(removed.has('arms')).toBe(true);
    for (const id of removed) expect(['arms', 'muscle', 'fat', 'skin', 'arteries', 'veins', 'ribs']).toContain(id);
  });
  it('raises the arms unless asked not to', () => {
    const down = cutLayer({ anatomy, arms: true }, 100);
    const raised = cutLayer({ anatomy }, 100);
    expect(count(down, 'arms')).toBeGreaterThan(100);
    expect(count(raised, 'arms')).toBe(0);
    expect(count(raised, 'spine')).toBe(count(down, 'spine'));
  });
  it('fits inside the scanner at every height', () => {
    for (let z = 1; z < BODY.top; z += 1) {
      const l = cutLayer({ anatomy }, z);
      l.organ.forEach((o, v) => {
        if (o === OUTSIDE) return;
        const r = Math.hypot(l.x0 + ((v % l.nx) + 0.5) * l.d, l.y0 + (Math.floor(v / l.nx) + 0.5) * l.d);
        if (r > GEOMETRY.fieldOfView / 2) throw new Error(`outside the scanner at ${z}`);
      });
    }
  });
  it('places each tumor inside its organ', () => {
    for (const [site, home] of [['brain', 'brain'], ['lung', 'lungs']] as const) {
      const [x, y, z] = TUMORS[site].center;
      const before = cutLayer({ anatomy }, z);
      const after = cutLayer({ anatomy, tumor: site }, z);
      expect(ORGAN_IDS[before.organ[at(before, x, y)]]).toBe(home);
      expect(ORGAN_IDS[after.organ[at(after, x, y)]]).toBe('tumor');
    }
  });
  it('puts the titanium hip in the left thigh bone', () => {
    const metal = materialIndex('titanium');
    const before = cutLayer({ anatomy }, 84.3);
    const after = cutLayer({ anatomy, implant: true }, 84.3);
    const changed = [...after.material.keys()].filter((v) => after.material[v] === metal);
    expect(changed.length).toBeGreaterThan(500);
    const inBone = changed.filter((v) => ['femurs', 'pelvis'].includes(ORGAN_IDS[before.organ[v]])).length;
    expect(inBone / changed.length).toBeGreaterThan(0.85);
  });
});

describe('coarse grid', () => {
  const grid = { nx: 120, ny: 70, nz: 40, d: 0.4, x0: -24, y0: -14, z0: 115.5 };
  const coarse = voxelize({ anatomy }, grid);
  it('keeps the size of an organ', () => {
    let fine = 0;
    for (let k = 0; k < 80; k++) fine += count(cutLayer({ anatomy }, 115.5 + (k + 0.5) * 0.2), 'lungs') * 0.002;
    const rough = coarse.organ.reduce((n, o) => n + (o === organIndex('lungs') ? 1 : 0), 0) * 0.064;
    expect(rough / fine).toBeGreaterThan(0.95);
    expect(rough / fine).toBeLessThan(1.05);
  });
  it('marks everything outside the body as air', () => {
    coarse.organ.forEach((o, v) => { if (o === OUTSIDE && coarse.material[v] !== AIR) throw new Error('matter outside the body'); });
  });
});

describe('surfaces', () => {
  it.each(['skin', 'shorts', 'muscles', 'skeleton', 'organs', 'vessels'] as const)('%s belong to known organs and fit the body', (name) => {
    const all = pieces(name);
    expect(all.length).toBeGreaterThan(0);
    for (const p of all) {
      expect(ORGANS[p.organ], p.organ).toBeDefined();
      expect(p.indices.length % 3).toBe(0);
      expect(p.indices.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(p.positions.length / 3);
      expect(p.positions.every((q, i) => (i % 3 === 2 ? q > -1 && q < BODY.top + 3 : Math.abs(q) < BODY.halfWidth + 1))).toBe(true);
    }
  });
  it('line up with the tissue grid', () => {
    const liver = pieces('organs').find((p) => p.title === 'Liver')!;
    let [match, n] = [0, 0];
    for (let i = 0; i < liver.positions.length; i += 60) {
      const [x, y, z] = liver.positions.subarray(i, i + 3);
      const l = cutLayer({ anatomy }, z);
      const near = [-2, 0, 2].flatMap((a) => [-2, 0, 2].map((b) => l.organ[at(l, x, y) + a + b * l.nx]));
      if (near.some((o) => ['veins', 'gallbladder', 'arteries'].includes(ORGAN_IDS[o]))) continue;
      n++;
      if (near.includes(organIndex('liver'))) match++;
    }
    expect(match / n).toBeGreaterThan(0.95);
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
