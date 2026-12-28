import { describe, expect, it } from 'vitest';
import { MATERIALS, WATER, linearAttenuationKev, materialIndex } from '../../src/body/model/materials.ts';
import { organSurface } from '../../src/body/model/mesh.ts';
import { ORGAN_IDS, organIndex, type OrganId } from '../../src/body/model/organs.ts';
import { TUMORS, buildBody } from '../../src/body/model/phantom.ts';
import { contains, ellipsoid, strut } from '../../src/body/model/shapes.ts';
import { voxelize } from '../../src/body/model/voxels.ts';

const grid = { nx: 88, ny: 56, nz: 184, d: 0.5, x0: -22, y0: -14, z0: 0 };
const volume = voxelize(buildBody(), grid);
const size = (id: OrganId) => volume.organ.reduce((n, o) => n + (o === organIndex(id) ? 1 : 0), 0) * grid.d ** 3;

describe('materials', () => {
  it('match published NIST attenuation values', () => {
    expect(linearAttenuationKev(WATER, 60)).toBeCloseTo(0.2059, 3);
    expect(linearAttenuationKev(MATERIALS[materialIndex('bone')], 60) / 1.92).toBeCloseTo(0.3148, 3);
  });
});

describe('shapes', () => {
  it('give an ellipsoid the right volume from its slices', () => {
    const e = ellipsoid([1, 2, 3], [2, 3, 4], [0.4, 0.7, 1.1]);
    let volumeSum = 0;
    const n = 4000;
    for (let i = 0; i < n; i++) {
      const s = e.section(e.zMin + ((e.zMax - e.zMin) * (i + 0.5)) / n);
      if (s) volumeSum += (Math.PI * s.a * s.b * (e.zMax - e.zMin)) / n;
    }
    expect(volumeSum).toBeCloseTo((4 / 3) * Math.PI * 24, 1);
  });
  it('make a strut pass through its own axis', () => {
    const s = strut([0, 0, 0], [6, 2, 4], 0.5).section(2)!;
    expect(contains(s, 3, 1)).toBe(true);
    expect(contains(s, 3, 2)).toBe(false);
  });
});

describe('body', () => {
  it('contains every organ', () => {
    for (const id of ORGAN_IDS) if (id !== 'tumor') expect(size(id), id).toBeGreaterThan(0);
  });
  it.each([['brain', 1100, 1700], ['lungs', 2000, 5000], ['liver', 900, 2000], ['kidneys', 150, 450], ['heart', 450, 1100], ['bladder', 80, 400], ['prostate', 15, 60]] as const)(
    'gives the %s a plausible adult volume', (id, low, high) => {
      expect(size(id)).toBeGreaterThan(low);
      expect(size(id)).toBeLessThan(high);
    });
  it('places the tumor at its declared center', () => {
    for (const site of ['brain', 'lung'] as const) {
      const [x, y, z] = TUMORS[site].center;
      const top = buildBody(site).filter((s) => { const c = s.section(z); return c && contains(c, x, y); }).at(-1);
      expect(top?.organ).toBe('tumor');
    }
  });
  it('builds a closed surface', () => {
    const { indices } = organSurface(buildBody(), 'bladder');
    const edges = new Map<string, number>();
    for (let i = 0; i < indices.length; i += 3) for (let k = 0; k < 3; k++) {
      const [a, b] = [indices[i + k], indices[i + ((k + 1) % 3)]];
      edges.set(`${a}:${b}`, (edges.get(`${a}:${b}`) ?? 0) + 1);
    }
    expect(indices.length).toBeGreaterThan(300);
    for (const key of edges.keys()) expect(edges.has(key.split(':').reverse().join(':'))).toBe(true);
  });
});
