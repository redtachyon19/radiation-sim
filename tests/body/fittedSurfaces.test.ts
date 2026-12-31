import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { it, expect } from 'vitest';
import { pieces, woman } from '../../scripts/body/read.ts';
import { cutLayer, type Layer } from '../../src/body/model/anatomy.ts';
import { organIndex } from '../../src/body/model/organs.ts';
import { readSurfaces } from '../../src/body/rendering/fittedSurfaces.ts';

const shells = pieces('female', 'organs');
const layers = new Map<number, Layer>();
it.each([['heart',1], ['liver',1], ['lungs',5], ['kidneys',2]] as const)('fits female %s to the scan', (id,count) => {
  const bytes = gunzipSync(readFileSync(new URL(`../../src/body/data/female/${id}-detail.bin`, import.meta.url)));
  const parts = readSurfaces(id, Uint8Array.from(bytes).buffer);
  expect(parts.size).toBe(count);
  for (const [title, part] of parts) {
    const base = shells.find(p => p.title === title && p.organ === id)!;
    const xyz = part.positions;
    expect(part.indices.length).toBe(base.indices.length*16);
    expect(part.indices.every(i => i < xyz.length/3)).toBe(true);
    expect(part.samples.length).toBe(xyz.length/3*4);
    expect(part.gap?.length).toBe(id === 'heart' ? xyz.length/3 : undefined);
    let max = 0, matches = 0;
    const target = organIndex(id);
    for (let i=0; i<xyz.length; i+=3) {
      const x=xyz[i], y=xyz[i+1], z=xyz[i+2];
      const p=base.positions;
      if (i<p.length) max=Math.max(max,Math.hypot(x-p[i],y-p[i+1],z-p[i+2]));
      const k=Math.floor((z-woman.z0)/woman.dz);
      if (!layers.has(k)) layers.set(k,cutLayer({anatomy:woman},woman.z0+(k+.5)*woman.dz));
      const l=layers.get(k)!;
      const v=Math.floor((y-l.y0)/l.d)*l.nx+Math.floor((x-l.x0)/l.d);
      search: for (let a=-2;a<=2;a++) for (let b=-2;b<=2;b++) {
        if (l.organ[v+a+b*l.nx]===target) { matches++; break search; }
      }
    }
    // Distances are in cm. Check the same slice within two cells of each surface point.
    expect.soft(max).toBeLessThan(.04);
    expect.soft(matches*3/xyz.length).toBeGreaterThan(.90);
  }
});
