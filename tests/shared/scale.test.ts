import { expect, it } from 'vitest';
import { spread } from '../../src/shared/Scale.tsx';

it('keeps the names on a scale apart, in order and on the scale', () => {
  for (const wanted of [[10, 12, 13, 200], [0, 0, 0], [290, 295, 300], [5]]) {
    const at = spread(wanted, 15, 0, 300);
    at.forEach((y, i) => {
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(300);
      if (i) expect(y - at[i - 1]).toBeGreaterThanOrEqual(15 - 1e-9);
    });
  }
  expect(spread([50, 100], 15, 0, 300)).toEqual([50, 100]);
});
