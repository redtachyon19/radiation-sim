import { describe, expect, it } from 'vitest';
import { pelvis, pieces, woman } from '../../scripts/body/read.ts';
import { EXTENT, HALF_WIDTH, OUTSIDE, cutLayer, measure, titaniumSkeleton, tumorOf, type Layer } from '../../src/body/model/anatomy.ts';
import { AIR, MATERIALS, WATER, linearAttenuationKev, materialIndex } from '../../src/body/model/materials.ts';
import { surface } from '../../src/body/model/mesh.ts';
import { ORGANS, ORGAN_IDS, SYSTEMS, belongsTo, organIndex, type OrganId } from '../../src/body/model/organs.ts';
import { voxelize } from '../../src/body/model/voxels.ts';
import { GEOMETRY } from '../../src/ct/model/settings.ts';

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
  it('can have its bones, and nothing else, made of titanium', () => {
    const z = (bottom + top) / 2;
    const [before, after] = [anatomy, titaniumSkeleton(anatomy)].map((a) => cutLayer({ anatomy: a }, z));
    const bone = ['bone', 'spongiosa', 'marrow'].map((m) => materialIndex(m as 'bone'));
    let swapped = 0;
    before.material.forEach((m, i) => {
      if (bone.includes(m)) swapped++;
      if (after.material[i] !== (bone.includes(m) ? materialIndex('titanium') : m)) throw new Error(`Wrong material at ${i}`);
    });
    expect(swapped).toBeGreaterThan(50);
    expect(after.organ).toEqual(before.organ);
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
  const expected: Range[] = sex === 'male' ? [['prostate', 10, 40], ['testes', 28, 60], ['bladder', 40, 400], ['rectum', 30, 150], ['pelvis', 400, 1200]] : [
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
  it.runIf(sex === 'male')('has more muscle than fat', () => {
    expect(volume[organIndex('muscle')]).toBeGreaterThan(1.3 * volume[organIndex('fat')]);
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
});

describe('body systems', () => {
  it('list every part exactly once', () => {
    const shown = ORGAN_IDS.filter((id) => id === 'fat' || (id !== 'tumor' && ORGANS[id].group !== 'filling'));
    expect(SYSTEMS.flatMap(([, ids]) => ids).sort()).toEqual([...shown].sort());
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

describe('the pelvis of the woman', () => {
  const part = (layer: 'organs' | 'skeleton' | 'vessels', title: string) => {
    const found = pieces('female', layer).filter((p) => p.title.toLowerCase() === title.toLowerCase());
    expect(found.length, title).toBeGreaterThan(0);
    return found.flatMap((p) => Array.from({ length: p.positions.length / 3 }, (_, i) => [...p.positions.subarray(3 * i, 3 * i + 3)]));
  };
  const middle = (points: number[][]) => [0, 1, 2].map((k) => points.reduce((a, p) => a + p[k], 0) / points.length);
  const apart = (a: number[][], b: number[][]) => Math.min(...a.map((p) => Math.min(...b.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])))));
  const thin = (points: number[][], step: number) => points.filter((_, i) => i % step === 0);
  it('has the wide arch under the pubic bones that women have', () => {
    const bone = part('skeleton', 'left hip bone');
    const front = bone.filter((p) => Math.abs(p[0]) < 1.2 && p[1] < 0);
    const top = Math.min(...front.map((p) => p[2]));
    // 2 cm below the joint the two bones are this far apart. In a man it is less than 4 cm.
    const gap = 2 * Math.min(...bone.filter((p) => Math.abs(p[2] - (top - 2)) < 0.25).map((p) => Math.abs(p[0])));
    expect(gap).toBeGreaterThan(4);
  });
  it.each(['left', 'right'])('leads the %s ureter from the kidney to the bladder', (side) => {
    const ureter = part('organs', `${side} ureter`);
    expect(apart(thin(ureter, 3), part('organs', 'urinary bladder'))).toBeLessThan(0.4);
    expect(apart(thin(ureter, 3), part('organs', `${side} renal pelvis and calyces`))).toBeLessThan(0.5);
  });
  it.each(['left', 'right'])('keeps the %s ovary inside the pelvis, next to its tube', (side) => {
    const ovary = part('organs', `${side} ovary`);
    const [x] = middle(ovary);
    expect(Math.abs(x)).toBeGreaterThan(2.5);
    expect(Math.abs(x)).toBeLessThan(6);
    expect(apart(ovary, part('organs', `${side} fallopian tube`))).toBeLessThan(0.5);
    expect(apart(part('organs', `${side} fallopian tube`), part('organs', 'uterus'))).toBeLessThan(0.6);
  });
  it('joins the vagina to the cervix', () => {
    expect(apart(part('organs', 'vagina'), part('organs', 'cervix'))).toBeLessThan(0.15);
  });
  // The way each channel goes from its opening, as depth and height. The end of the rectum is slanted.
  it.each([['vagina', 0, 1], ['urethra', 0.16, 0.99], ['rectum', -0.55, 0.83]] as const)('leaves the lower end of the %s open', (title, back, up) => {
    const points = part('organs', title).map((p) => [p[0], p[1] * up - p[2] * back, p[1] * back + p[2] * up]);
    const bottom = Math.min(...points.map((p) => p[2]));
    const end = points.filter((p) => p[2] < bottom + 0.08);
    const [x, y] = middle(end);
    // A closed end would have points all over it. An open one only has its rim.
    expect(Math.min(...end.map((p) => Math.hypot(p[0] - x, p[1] - y)))).toBeGreaterThan(0.1);
  });
  it('ends the rectum at the opening of the model, inside its ring muscle', () => {
    const rectum = part('organs', 'rectum');
    const bottom = Math.min(...rectum.map((p) => p[2]));
    const end = middle(rectum.filter((p) => p[2] < bottom + 0.4));
    expect(Math.hypot(end[0], end[1] - 1.8, end[2] - 89.7)).toBeLessThan(0.6);
    const ring = pieces('female', 'muscles').filter((p) => p.title === 'External anal sphincter').flatMap((p) => Array.from({ length: p.positions.length / 3 }, (_, i) => [...p.positions.subarray(3 * i, 3 * i + 3)]));
    const around = new Set(ring.map((p) => Math.floor((Math.atan2(p[1] - end[1], p[0] - end[0]) / Math.PI + 1) * 6)));
    expect(around.size).toBeGreaterThanOrEqual(12);
  });
  it('leads the bile from the liver and gallbladder to the bowel', () => {
    const duct = part('organs', 'common bile duct');
    expect(apart(duct, part('organs', 'cystic duct'))).toBeLessThan(0.4);
    expect(apart(duct, part('organs', 'pancreatic duct'))).toBeLessThan(0.6);
    expect(apart(part('organs', 'cystic duct'), part('organs', 'gallbladder'))).toBeLessThan(0.6);
  });
  it('ends the spinal cord between the first and the second bone of the lower back', () => {
    const lowest = Array.from({ length: 60 }, (_, i) => 100 + i * 0.5).find((z) => count(cutLayer({ anatomy: woman }, z), 'cord') > 0)!;
    const level = (name: string) => middle(part('skeleton', name))[2];
    expect(lowest).toBeLessThan(level('first lumbar vertebra'));
    expect(lowest).toBeGreaterThan(level('third lumbar vertebra'));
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
  it.each([[woman, 'Liver — veins', 'veins'], [woman, 'Left deep femoral artery', 'arteries'], [pelvis, 'Pelvic left gluteus maximus arteries', 'arteries']] as const)('puts small vessels into the grid too: $1', (anatomy, title, id) => {
    const part = pieces(anatomy.sex, 'vessels').find((p) => p.title === title)!;
    const layers = new Map<number, Layer>();
    // By area, because a hair-thin tip has as many corners as a wide branch.
    let [near, all] = [0, 0];
    for (let t = 0; t < part.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((n) => part.positions.subarray(3 * part.indices[t + n], 3 * part.indices[t + n] + 3));
      const [u, w] = [b, c].map((q) => [0, 1, 2].map((n) => q[n] - a[n]));
      const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
      const [x, y, z] = [0, 1, 2].map((n) => (a[n] + b[n] + c[n]) / 3);
      const k = Math.floor((z - anatomy.z0) / anatomy.dz);
      const l = layers.get(k) ?? cutLayer({ anatomy, arms: true }, z);
      layers.set(k, l);
      const cell = at(l, x, y);
      all += area;
      if ([0, -1, 1, -l.nx, l.nx].some((d) => l.organ[cell + d] === organIndex(id))) near += area;
    }
    // It was under 0.05 before. The rest is thinner than a cell.
    expect(near / all).toBeGreaterThan(0.3);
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
  it.each(['skeleton', 'organs', 'vessels', 'muscles', 'fat'] as const)('of the male %s lie under his skin', (name) => {
    const layers = new Map<number, Layer>();
    const groin = pieces('male', 'skin').find((p) => p.texture === 'groin')!.positions;
    // The outside of the glans is the skin itself, so its points lie on the edge of the body and not under it. What lies behind it still counts.
    const onSkin = (x: number, y: number, z: number) => {
      for (let k = 0; k < groin.length; k += 3) if (Math.hypot(groin[k] - x, groin[k + 1] - y, groin[k + 2] - z) < 0.05) return true;
      return false;
    };
    for (const p of pieces('male', name)) {
      let [out, n] = [0, 0];
      for (let i = 0; i < p.positions.length; i += 9) {
        const [x, y, z] = p.positions.subarray(i, i + 3);
        if (p.title === 'Glans penis' && onSkin(x, y, z)) continue;
        const k = Math.floor((z - pelvis.z0) / pelvis.dz);
        if (k < 1 || k >= pelvis.nz - 1) continue;
        if (!layers.has(k)) layers.set(k, cutLayer({ anatomy: pelvis }, pelvis.z0 + (k + 0.5) * pelvis.dz));
        const l = layers.get(k)!;
        const v = at(l, x, y);
        n++;
        // The surfaces are smoother than the cells of the grid, so the next cell counts as well.
        if (Math.abs(x) > 20 || [0, -1, 1, -l.nx, l.nx].every((a) => l.organ[v + a] === OUTSIDE)) out++;
      }
      expect(out / Math.max(1, n), p.title).toBeLessThan(0.005);
    }
  });
  it('of his urethra run inside the tissue around it', () => {
    const part = (title: string) => pieces('male', 'organs').find((p) => p.title === title)!;
    const { positions: q, indices } = part('Corpus spongiosum of penis');
    const { positions: u } = part('Urethra');
    let [inside, n] = [0, 0];
    for (let i = 0; i < u.length; i += 3) {
      const [x, y, z] = u.subarray(i, i + 3);
      if (y > -5.4 || y < -14.5) continue;
      // A line to the side crosses the surface an odd number of times from inside.
      let crossed = 0;
      for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
        const side = (e: number, f: number) => (q[f + 1] - q[e + 1]) * (z - q[e + 2]) - (q[f + 2] - q[e + 2]) * (y - q[e + 1]);
        const [w, v, r] = [side(b, c), side(c, a), side(a, b)];
        if ((w > 0) !== (v > 0) || (v > 0) !== (r > 0)) continue;
        if ((w * q[a] + v * q[b] + r * q[c]) / (w + v + r) > x) crossed++;
      }
      n++;
      inside += crossed % 2;
    }
    expect(n).toBeGreaterThan(20);
    expect(inside / n).toBeGreaterThan(0.95);
  });
  it('of the root of his penis lie under the prostate, not in it', () => {
    const all = (title: string) => pieces('male', 'organs').filter((p) => p.title === title);
    const root = all('Corpus cavernosum of penis'), prostate = all('Prostate');
    expect(root.length * prostate.length).toBeGreaterThan(0);
    let [inside, n] = [0, 0];
    for (const { positions: u } of root) for (let i = 0; i < u.length; i += 3) {
      const [x, y, z] = u.subarray(i, i + 3);
      if (y < -6 || Math.abs(x) > 2) continue;
      let crossed = 0;
      for (const { positions: q, indices } of prostate) for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
        const side = (e: number, f: number) => (q[f + 1] - q[e + 1]) * (z - q[e + 2]) - (q[f + 2] - q[e + 2]) * (y - q[e + 1]);
        const [w, v, r] = [side(b, c), side(c, a), side(a, b)];
        if ((w > 0) !== (v > 0) || (v > 0) !== (r > 0)) continue;
        if ((w * q[a] + v * q[b] + r * q[c]) / (w + v + r) > x) crossed++;
      }
      n++;
      inside += crossed % 2;
    }
    expect(n).toBeGreaterThan(20);
    expect(inside / n).toBeLessThan(0.02);
  });
  it('of his glans fill the glans of the skin, from the ridge to the tip', () => {
    const organ = pieces('male', 'organs').find((p) => p.title === 'Glans penis')!.positions;
    const span = (p: ArrayLike<number>, k: number) => { let [a, b] = [Infinity, -Infinity]; for (let i = k; i < p.length; i += 3) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); } return [a, b]; };
    const [low, high] = span(organ, 2);
    let tip = Infinity;
    for (const { positions: p } of pieces('male', 'skin').filter((q) => q.title === 'Skin'))
      for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i]) < 0.6 && p[i + 1] < -14.5) tip = Math.min(tip, p[i + 2]);
    expect(low - tip).toBeGreaterThan(0.05);
    expect(low - tip).toBeLessThan(0.35);
    // The ridge on the skin is 2.2 cm above the tip in the Flaccid preset.
    expect(high - tip).toBeGreaterThan(1.5);
    expect(high - tip).toBeLessThan(2.5);
  });
  it('of his glans are round, and meet the shaft without a gap', () => {
    const organs = pieces('male', 'organs');
    const glans = organs.find((p) => p.title === 'Glans penis')!, shaft = organs.find((p) => p.title === 'Corpus cavernosum of penis')!;
    expect(glans.positions.length / 3).toBeGreaterThan(1000);
    // The upper edge of the glans lies on the tissue behind it.
    let top = 0;
    for (let i = 0; i < glans.positions.length; i += 3) if (glans.positions[i + 2] > glans.positions[top + 2]) top = i;
    const [x, y, z] = glans.positions.slice(top, top + 3);
    let gap = Infinity;
    for (let i = 0; i < shaft.positions.length; i += 3) gap = Math.min(gap, Math.hypot(shaft.positions[i] - x, shaft.positions[i + 1] - y, shaft.positions[i + 2] - z));
    expect(gap).toBeLessThan(0.25);
  });
  it('of his glans are those of his skin, with the same picture', () => {
    const glans = pieces('male', 'organs').find((p) => p.title === 'Glans penis')!;
    const groin = pieces('male', 'skin').find((p) => p.texture === 'groin')!;
    expect(glans.texture).toBe('groin');
    expect(glans.uv!.length / 2).toBe(glans.positions.length / 3);
    // Points of the skin that the organ shares lie at the same place in the picture.
    let shared = 0;
    for (let i = 0; i < 1400; i++) {
      for (let k = 0; k < groin.uv!.length / 2; k++) {
        if (Math.abs(groin.uv![k * 2] - glans.uv![i * 2]) > 1e-4 || Math.abs(groin.uv![k * 2 + 1] - glans.uv![i * 2 + 1]) > 1e-4) continue;
        if (Math.hypot(...[0, 1, 2].map((c) => groin.positions[k * 3 + c] - glans.positions[i * 3 + c])) < 0.05) { shared++; break; }
      }
    }
    expect(shared / 1400).toBeGreaterThan(0.98);
  });
  it('of his urethra end at the slit in the skin of the glans', () => {
    // The slit in the Flaccid preset, at its outer end: depth and height in cm.
    const u = pieces('male', 'organs').find((p) => p.title === 'Urethra')!.positions;
    const slit = pieces('male', 'skin').filter((p) => p.title === 'Skin').flatMap(({ positions: p }) => {
      const out: number[][] = [];
      for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i]) < 0.02 && p[i + 1] < -14 && p[i + 2] > 80.8 && p[i + 2] < 81.6) out.push([p[i], p[i + 1], p[i + 2]]);
      return out;
    });
    expect(slit.length).toBeGreaterThan(5);
    let end = [0, 0, Infinity];
    for (let i = 0; i < u.length; i += 3) if (u[i + 2] < end[2]) end = [u[i], u[i + 1], u[i + 2]];
    expect(Math.min(...slit.map((s) => Math.hypot(s[0] - end[0], s[1] - end[1], s[2] - end[2])))).toBeLessThan(0.12);
  });
  it('of his shaft fill the skin around it', () => {
    // Side to side, halfway along the free part in the Flaccid preset.
    const wide = (p: ArrayLike<number>) => { let x = 0; for (let i = 0; i < p.length; i += 3) if (p[i + 1] < -13 && p[i + 2] > 84.5 && p[i + 2] < 86) x = Math.max(x, Math.abs(p[i])); return x; };
    const skin = Math.max(...pieces('male', 'skin').filter((p) => p.title === 'Skin').map((p) => wide(p.positions)));
    const tissue = wide(pieces('male', 'organs').find((p) => p.title === 'Corpus cavernosum of penis')!.positions);
    expect(tissue / skin).toBeGreaterThan(0.75);
    expect(tissue / skin).toBeLessThan(0.97);
  });
  describe('of his scrotum', () => {
    /** The kinds of tissue in part of a slice. */
    const found = (z: number, [x0, x1, y0, y1]: number[]) => {
      const l = cutLayer({ anatomy: pelvis, arms: true }, z);
      const out: string[] = [];
      for (let x = x0; x < x1; x += l.d) for (let y = y0; y < y1; y += l.d) out.push(l.organ[at(l, x, y)] === OUTSIDE ? 'outside' : ORGAN_IDS[l.organ[at(l, x, y)]]);
      return out;
    };
    it('has both testes hanging near its lower end', () => {
      const lowest = (p: ArrayLike<number>, inside = (_x: number, _y: number) => true) => {
        let z = Infinity;
        for (let i = 0; i < p.length; i += 3) if (inside(p[i], p[i + 1])) z = Math.min(z, p[i + 2]);
        return z;
      };
      // Behind the penis and in front of the thighs.
      const skin = Math.min(...pieces('male', 'skin').filter((p) => p.title === 'Skin').map((p) => lowest(p.positions, (x, y) => Math.abs(x) < 2 && y > -11 && y < -9)));
      for (const title of ['Left testis', 'Right testis']) {
        const gap = lowest(pieces('male', 'organs').find((p) => p.title === title)!.positions) - skin;
        expect(gap, title).toBeGreaterThan(0.2);
        expect(gap, title).toBeLessThan(1.2);
      }
    });
    it('has no fat in it', () => {
      for (let z = 79.6; z < 83; z += 0.4) {
        const all = found(z, [-2.2, 2.2, -12, -8.4]);
        // Where it presses against a thigh, a few cells can count as the thigh's.
        expect(all.filter((o) => o === 'fat').length / all.length, `at ${z}`).toBeLessThan(0.01);
      }
    });
    it('has open air behind it, between the thighs', () => {
      expect(found(83.33, [-1.2, 1.2, -7, -5]).filter((o) => o === 'outside').length).toBeGreaterThan(20);
    });
  });
  describe('at the end of his bowel', () => {
    // The opening in the skin model, and the direction into the body there, in cm.
    const rim = [-0.052, 2.034, 84.943];
    const inward = [0, -Math.sin((25 * Math.PI) / 180), Math.cos((25 * Math.PI) / 180)];
    const back = [0, inward[2], -inward[1]];
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    /** Each point as seen square on to the skin: to the side, to the back, and how deep. */
    const seen = (layer: 'skin' | 'muscles' | 'organs', title: string) => {
      const out: number[][] = [];
      for (const { positions: p } of pieces('male', layer).filter((x) => x.title === title))
        for (let i = 0; i < p.length; i += 3) {
          const off = [p[i] - rim[0], p[i + 1] - rim[1], p[i + 2] - rim[2]];
          out.push([off[0], dot(off, back), dot(off, inward)]);
        }
      return out;
    };
    it('have an opening that is not pressed shut', () => {
      const near = seen('skin', 'Skin').filter(([x, y, z]) => Math.hypot(x, y) < 0.6 && Math.abs(z) < 0.3);
      expect(near.length).toBeGreaterThan(20);
      for (const [x, y, z] of near) if (Math.abs(z) < 0.05) expect(Math.hypot(x, y)).toBeGreaterThan(0.18);
    });
    it('have the ring muscle flat under the skin, on every side of the opening', () => {
      const ring = seen('muscles', 'External anal sphincter');
      const depths = ring.map((p) => p[2]);
      expect(Math.min(...depths)).toBeGreaterThan(0);
      expect(Math.max(...depths)).toBeLessThan(1.3);
      const sides = new Set(ring.map(([x, y]) => Math.floor(((Math.atan2(y, x) / Math.PI + 1) / 2) * 11.999)));
      expect(sides.size).toBe(12);
      // The canal slants forward from the opening, and its radius is 0.26 cm. None of the muscle may lie in it.
      const canal = [-0.0933, -0.8275, 0.5537];
      const along = [canal[0], dot(canal, back), dot(canal, inward)];
      for (const p of ring) {
        const far = dot(p, along);
        expect(Math.hypot(...p.map((v, k) => v - far * along[k]))).toBeGreaterThan(0.26);
      }
    });
    it('have the rectum reach the opening', () => {
      expect(Math.min(...seen('organs', 'Rectum').map((p) => Math.hypot(...p)))).toBeLessThan(0.6);
    });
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

describe('the light copy of her skin', () => {
  it('leaves no gap where its pieces meet', () => {
    const edges = (name: 'skin' | 'light-skin') => pieces('female', name as 'skin').filter((p) => p.title === 'Skin').map((p) => {
      const point = (v: number) => p.positions.subarray(3 * v, 3 * v + 3).join();
      const count = new Map<string, number>();
      for (let t = 0; t < p.indices.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        const key = [point(p.indices[t + a]), point(p.indices[t + b])].sort().join(' ');
        count.set(key, (count.get(key) ?? 0) + 1);
      }
      return [...count].filter(([, n]) => n === 1).map(([key]) => key).sort();
    });
    const [full, light] = [edges('skin'), edges('light-skin')];
    expect(full.every((e) => e.length > 50)).toBe(true);
    expect(light).toEqual(full);
  });
});
