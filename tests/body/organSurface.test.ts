import { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { pieces } from '../../scripts/body/read.ts';
import { coronaryDistance, organSurface, profile } from '../../src/body/rendering/organSurface.ts';

const organs = pieces('female', 'organs');
describe('organ surfaces', () => {
  it('assigns the eight finishes to the expected anatomical parts', () => {
    const counts = new Map<string, number>();
    for (const piece of organs) {
      const kind = profile(piece);
      if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    expect(Object.fromEntries(counts)).toEqual({
      wall: 1, muscle: 5, valve: 4, liver: 1, lung: 5, kidney: 2, pyramid: 2, collecting: 2,
    });
    for (const piece of [...organs, ...pieces('male', 'organs')].filter(p => /ureter/i.test(p.title))) {
      expect(profile(piece)).toBeNull();
    }
  });

  it('uses separate shader programs for different tissues', () => {
    const programs = new Set<string>();
    for (const piece of organs) {
      const material = organSurface(piece, new BufferGeometry());
      if (material) programs.add(material.customProgramCacheKey());
    }
    expect(programs.size).toBe(8);
  });

  it('tracks the actual coronary paths without changing the wall mesh', () => {
    const wall = organs.find(p => profile(p) === 'wall')!;
    const before = wall.positions.slice();
    const distances = coronaryDistance(wall.positions, pieces('female', 'vessels'));
    expect(distances.count).toBe(before.length / 3);
    expect(Math.min(...distances.array)).toBeLessThan(.1);
    expect(Math.max(...distances.array)).toBeGreaterThan(.6);
    expect(wall.positions).toEqual(before);
  });
});
