import { mulberry32 } from '../../shared/random.ts';
import type { MaterialName } from './materials.ts';
import type { OrganId } from './organs.ts';
import { clip, ellipsoid, interpolator, loft, mirror, shell, strut, type Shape, type Station } from './shapes.ts';

export type TumorSite = 'brain' | 'lung' | 'prostate' | null;

export const BODY = { bottom: 0, top: 92, halfWidth: 22, halfDepth: 14 };

const TORSO: Station[] = [
  [0, 0, 0, 17.2, 10.2], [5, 0, 0, 17.8, 11.3], [10, 0, 0, 17.6, 11.5], [16, 0, 0, 16.8, 10.9], [23, 0, 0, 14.9, 10],
  [30, 0, 0, 14.6, 10.2], [38, 0, 0, 15.5, 10.9], [45, 0, 0, 16.6, 11.3], [52, 0, 0, 18.2, 10.9], [56, 0, 0, 19.6, 9.9],
  [59, 0, 0.2, 18.6, 8.6], [61.5, 0, 0.4, 14, 7.4], [64, 0, 0.6, 8.6, 6.6], [67, 0, 0.6, 6.3, 6.3], [73, 0, 0.8, 6.1, 6.4], [76, 0, 1, 5.5, 6],
];
const HEAD: Station[] = [
  [68.6, 0, -4.6, 0.4, 0.4], [69.6, 0, -3.8, 3.4, 4], [72, 0, -2, 5.9, 7.2], [76, 0, -0.9, 7, 9.1], [81, 0, -0.6, 7.7, 9.8],
  [85, 0, -0.4, 7.7, 9.8], [88.5, 0, -0.2, 6.3, 8], [91, 0, 0, 3.6, 4.7], [92, 0, 0, 0, 0],
];
const CAGE: Station[] = [
  [28, 0, 0.6, 12.4, 8.2], [36, 0, 0.6, 13.4, 9], [44, 0, 0.6, 13.6, 9.3], [52, 0, 0.6, 12.5, 8.7], [58, 0, 0.8, 9.6, 7.2], [62.5, 0, 1.2, 5.6, 5],
];
const RIGHT_LUNG: Station[] = [
  [35, -6.6, 1.8, 0, 0], [36.5, -6.8, 1.6, 4, 4.6], [40, -6.9, 1, 5.2, 6], [46, -6.8, 0.6, 5.4, 6.4], [52, -6.1, 0.6, 5, 6],
  [57, -4.8, 0.9, 3.9, 4.8], [60, -3.8, 1.3, 2.4, 3], [61.8, -3.4, 1.6, 0, 0],
];
const LEFT_LUNG: Station[] = [
  [35, 7, 2.2, 0, 0], [36.5, 7.2, 2, 3.8, 4.4], [40, 7.3, 1.4, 4.8, 5.8], [46, 7, 0.8, 5.2, 6.3], [52, 6.1, 0.6, 5, 6],
  [57, 4.8, 0.9, 3.9, 4.8], [60, 3.8, 1.3, 2.4, 3], [61.8, 3.4, 1.6, 0, 0],
];
const SPINE_CURVE = interpolator([8, 17, 24, 30, 38, 46, 54, 60, 65, 74], [6.6, 3.9, 3, 3.6, 5, 5.8, 5.4, 3.9, 2.6, 2]);

export const PLACEHOLDER_LIMBS: { name: string; slicer: ReturnType<typeof loft> }[] = (() => {
  const leg = loft([
    [-83, 10, -5, 4.2, 9], [-81, 10, -4, 4.4, 9], [-78, 10, 0.5, 3.8, 5], [-73, 9.8, 1, 3.8, 4.2], [-55, 9.6, 1.4, 5.6, 6],
    [-43, 9.4, 0, 5.4, 5.8], [-38, 9.4, -0.4, 5.9, 6.2], [-15, 9.2, 0, 7.8, 8.4], [-0.4, 8.7, 0, 8.4, 9.9],
  ]);
  const arm = loft([
    [-9, 28.6, -2, 0.8, 1.6], [-5, 28.6, -1.6, 1.6, 3.8], [2, 28.2, -1, 1.9, 3.8], [8, 27.6, -0.4, 2.3, 2.8], [22, 26, 0, 4, 4],
    [30, 24.8, 0, 3.9, 4.2], [44, 23, 0, 4.4, 4.8], [53, 21.8, 0, 4.4, 5.2], [57, 20.6, 0, 3.4, 4.4], [59, 19.6, 0, 1, 1.6],
  ]);
  return [
    { name: 'Left arm', slicer: arm }, { name: 'Right arm', slicer: mirror(arm) },
    { name: 'Left leg', slicer: leg }, { name: 'Right leg', slicer: mirror(leg) },
  ];
})();

function head(add: Adder): void {
  add('body', 'soft', ellipsoid([0, -10.4, 77.5], [1.3, 1.5, 2.1]));
  add('body', 'soft', ellipsoid([7.7, 0.4, 79], [0.6, 1.5, 2.6]), true);
  add('skull', 'bone', shell(ellipsoid([0, -0.3, 82.8], [7.1, 9.2, 8.5]), ellipsoid([0, -0.3, 82.8], [6.5, 8.6, 7.9])));
  add('brain', 'water', ellipsoid([0, -0.3, 82.8], [6.5, 8.6, 7.9]));
  add('brain', 'brain', ellipsoid([0, -0.3, 82.9], [6.15, 8.25, 7.5]));
  add('brain', 'water', ellipsoid([0, -0.3, 86], [0.14, 7.8, 5]));
  add('brain', 'water', ellipsoid([0.9, -0.8, 84.4], [0.55, 3.2, 1.3], [0, 0, 0.25]), true);
  add('skull', 'bone', clip(ellipsoid([0, -2.4, 77], [5.2, 6, 2]), () => [-7.6, 0.5], 75.6, 77.4));
  add('skull', 'spongiosa', clip(ellipsoid([0, -2.4, 77], [4.8, 5.6, 1.7]), () => [-7.2, 0.1], 75.9, 77.1));
  add('skull', 'spongiosa', ellipsoid([4.4, 1.2, 77.2], [1.9, 1.6, 1.4]), true);
  add('brainstem', 'brain', loft([[73.2, 0, 1.9, 0.7, 0.7], [76, 0, 1.6, 1.1, 1], [79, 0, 0.9, 1.6, 1.4], [81, 0, 0.6, 1.4, 1.2]]));
  add('skull', 'spongiosa', ellipsoid([0, -6.2, 75.4], [3.9, 2.4, 2.7]));
  add('airway', 'air', ellipsoid([2.5, -6.3, 75.8], [1.3, 1.5, 1.6]), true);
  add('airway', 'air', ellipsoid([0.55, -6.6, 76.2], [0.4, 2.8, 1.9]), true);
  add('airway', 'air', ellipsoid([1.4, -8.5, 81.4], [1.1, 0.4, 0.8]), true);
  add('eyes', 'fat', ellipsoid([3.1, -6.6, 79.3], [1.8, 2.3, 1.6]), true);
  add('eyes', 'water', ellipsoid([3.2, -7.7, 79.3], [1.2, 1.2, 1.2]), true);
  const jaw = (inset: number) => loft([[69.8, 0, -2.6, 3.9, 5.6], [71.5, 0, -2, 5.1, 6.6], [74.4, 0, -1.4, 5.8, 7]], inset);
  add('skull', 'bone', clip(shell(jaw(0), jaw(0.9)), (z) => [-99, z < 71.8 ? -2.4 : -0.6]));
  add('skull', 'bone', clip(shell(loft([[72, 0, -2.6, 3.4, 5.2], [74, 0, -2.6, 3.4, 5.2]]), loft([[71, 0, -2.6, 2.5, 4.3], [75, 0, -2.6, 2.5, 4.3]])), () => [-99, -2.4]));
}

function torso(add: Adder): void {
  add('ribs', 'muscle', loft(CAGE, 0.1));
  add('ribs', 'fat', loft(CAGE, 0.9));
  for (let i = 0; i < 10; i++) {
    const z0 = 36.4 + i * 2.35;
    const slope = 0.36;
    const outer = loft(CAGE);
    const band = (half: number) => (z: number): [number, number] => {
      const front = i < 2 ? -3 + i : -99;
      return [Math.max(front, (z - z0 - half) / slope), (z - z0 + half) / slope];
    };
    add('ribs', 'bone', clip(shell(outer, loft(CAGE, 0.85)), band(0.55), z0 - 4.2, z0 + 4.2));
    add('ribs', 'spongiosa', clip(shell(loft(CAGE, 0.22), loft(CAGE, 0.62)), band(0.3), z0 - 4, z0 + 4));
  }
  add('body', 'muscle', loft([[17, 6.4, 5.2, 3.6, 2.6], [30, 3.8, 6.4, 2.8, 2.2], [45, 3.4, 8.6, 2.4, 1.3], [58, 3, 6.6, 2.4, 1.4]]), true);
  add('ribs', 'bone', loft([[43, 0, -8.4, 0.9, 0.4], [46, 0, -8.7, 1.6, 0.55], [55, 0, -8.2, 1.7, 0.55], [57.5, 0, -7.4, 2.4, 0.6], [59.4, 0, -6.6, 2.1, 0.6]]));
  add('ribs', 'spongiosa', loft([[44, 0, -8.5, 0.6, 0.2], [46, 0, -8.7, 1.3, 0.3], [55, 0, -8.2, 1.4, 0.3], [57.5, 0, -7.4, 2.1, 0.35], [59, 0, -6.7, 1.8, 0.35]]));
  add('ribs', 'bone', strut([1.6, -6.2, 59.2], [15.4, -1, 60], 0.65), true);
  add('ribs', 'bone', strut([6.6, 9.3, 46], [13.2, 5.4, 58.6], 0.42, 3.4), true);
  add('ribs', 'bone', ellipsoid([16.2, 1, 57], [2.2, 2.2, 2.3]), true);
  add('ribs', 'spongiosa', ellipsoid([16.2, 1, 57], [1.8, 1.8, 1.9]), true);
  add('lungs', 'lung', loft(RIGHT_LUNG));
  add('lungs', 'lung', loft(LEFT_LUNG));
}

function vessels(add: Adder): void {
  const random = mulberry32(11);
  for (const side of [-1, 1]) {
    const lung = loft(side < 0 ? RIGHT_LUNG : LEFT_LUNG, 0.7);
    const hilum: [number, number, number] = [side * 2.6, 1.2, 48];
    for (let i = 0; i < 50; i++) {
      const z = 38 + 20 * random();
      const s = lung.section(z);
      const angle = 2 * Math.PI * random();
      const reach = 0.55 + 0.4 * random();
      if (!s) continue;
      const tip: [number, number, number] = [s.cx + s.a * reach * Math.cos(angle), s.cy + s.b * reach * Math.sin(angle), z];
      const start = hilum.map((v, k) => v + 0.3 * random() * (tip[k] - v)) as [number, number, number];
      add('lungs', 'blood', strut(start, tip, 0.14 + 0.16 * random()));
    }
  }
}

function mediastinum(add: Adder): void {
  add('heart', 'muscle', ellipsoid([2.3, -2.9, 43.6], [5.4, 4.3, 5.3], [0, 0.35, 0.5]));
  add('heart', 'blood', ellipsoid([3.9, -2.7, 42.8], [2.5, 1.7, 3.3], [0, 0.35, 0.5]));
  add('heart', 'blood', ellipsoid([0.2, -4.2, 43.8], [2.2, 1.6, 3.4], [0, 0.35, 0.5]));
  add('heart', 'blood', ellipsoid([0.6, 0, 46], [2.8, 1.4, 1.8]));
  add('heart', 'blood', loft([[46, -0.3, -2.8, 1.5, 1.5], [51.5, -1.3, -2.9, 1.5, 1.5], [54, -0.8, -1.8, 1.4, 1.6]]));
  add('heart', 'blood', strut([-1.9, -2.6, 53.6], [3.2, 3.2, 53.6], 1.35));
  add('heart', 'blood', loft([[21, 0.9, 0.2, 0.9, 0.9], [30, 1, 1.1, 1, 1], [38, 1.6, 3, 1.1, 1.1], [46, 2.2, 3.8, 1.2, 1.2], [53, 2.4, 2.8, 1.3, 1.3]]));
  add('heart', 'blood', loft([[21, -1.5, 0.4, 1, 0.8], [30, -1.7, 0.8, 1.1, 0.9], [37, -2, -0.4, 1.2, 1], [40, -1.9, -1.6, 1.2, 1]]));
  add('esophagus', 'soft', loft([[37, 0.9, 1.4, 0.8, 0.6], [46, 0.2, 3, 0.8, 0.55], [56, 0.2, 2.5, 0.8, 0.5], [70, 0, 0.6, 0.8, 0.45]]));
  add('airway', 'cartilage', loft([[50, 0, 0.9, 1.15, 1.05], [58, 0, 0.6, 1.1, 1.05], [66, 0, -2, 1.3, 1.2], [68.4, 0, -2.4, 1.2, 1.1]]));
  add('airway', 'air', loft([[50, 0, 0.9, 0.9, 0.8], [58, 0, 0.6, 0.85, 0.8], [66, 0, -2, 0.9, 0.8], [69, 0, -2.2, 1, 0.6], [74, 0, -1.6, 1.1, 0.6]]));
  add('airway', 'air', strut([0, 0.9, 50.6], [4.6, 1.4, 47], 0.6), true);
}

function spine(add: Adder): void {
  const y = SPINE_CURVE;
  const zs = [17.5, 24, 34.5, 45, 56, 61.5, 73];
  const width = interpolator(zs, [2.4, 2.35, 2.1, 1.6, 1.45, 1.3, 0.95]);
  const depth = interpolator(zs, [1.75, 1.75, 1.6, 1.45, 1.25, 1, 0.8]);
  const back = (z: number) => y(z) + depth(z) + 0.75;
  add('spine', 'cartilage', loft(zs.map((z): Station => [z, 0, y(z), width(z) - 0.1, depth(z) - 0.1])));
  const vertebra = (z: number, height: number, spinous: number, transverse: number) => {
    const half = height * 0.39;
    const station = (h: number, inset: number): Station => [h, 0, y(z), width(z) - inset, depth(z) - inset];
    const arch = (inset: number): Station[] => [z - half * 0.8, z + half * 0.6].map((h) => [h, 0, back(z), 1.35 - inset, 1.15 - inset]);
    add('spine', 'bone', strut([0, back(z) + 0.9, z], [0, back(z) + 0.9 + spinous, z - spinous * 0.45], 0.42, 0.75));
    add('spine', 'bone', strut([0.9, back(z) + 0.3, z], [transverse, back(z) + 0.8, z + 0.2], 0.5), true);
    add('spine', 'bone', loft(arch(0)));
    add('spine', 'bone', loft([station(z - half, 0), station(z, 0.14), station(z + half, 0)]));
    add('spine', 'spongiosa', loft([station(z - half + 0.18, 0.2), station(z, 0.32), station(z + half - 0.18, 0.2)]));
  };
  let base = 17.5;
  for (let i = 0; i < 5; i++, base += 3.4) vertebra(base + 1.7, 3.4, 2.7, 3.9);
  for (let i = 0; i < 12; i++, base += 2.25) vertebra(base + 1.125, 2.25, i > 9 ? 1.9 : 2.3, 2.9);
  for (let i = 0; i < 7; i++, base += 1.6) vertebra(base + 0.8, 1.6, 1.7, 2.3);
  add('spine', 'bone', loft([[7.6, 0, 6.6, 0.8, 0.5], [10, 0, 7, 2.6, 0.9], [14, 0, 6.2, 4.4, 1.5], [17.4, 0, 4.8, 5, 2]]));
  add('spine', 'spongiosa', loft([[9, 0, 6.8, 1.2, 0.3], [10, 0, 7, 2.3, 0.6], [14, 0, 6.2, 4.1, 1.2], [17.1, 0, 4.8, 4.7, 1.7]]));
  const canal = [14, 17, 24, 30, 38, 46, 54, 60, 65, 70, 73.6];
  add('spine', 'water', loft(canal.map((z): Station => [z, 0, z < 17 ? 6.6 : back(z), 0.85, 0.72])));
  add('cord', 'brain', loft(canal.slice(3).map((z): Station => [z, 0, back(z), 0.55, 0.45])));
}

function abdomen(add: Adder): void {
  add('liver', 'liver', ellipsoid([-6.2, -0.4, 34.2], [5.9, 6.7, 5.6], [0, 0.2, 0]));
  add('liver', 'liver', ellipsoid([-0.8, -4, 35.4], [5.4, 3.4, 2.9], [0, 0.15, 0]));
  add('liver', 'water', ellipsoid([-4.6, -5.2, 30], [1.2, 1.4, 2.2]));
  add('stomach', 'soft', ellipsoid([5.6, -2.4, 33.8], [3.4, 3.6, 4.6], [0, 0.5, 0]));
  add('stomach', 'water', ellipsoid([5.6, -2.4, 33.8], [3, 3.2, 4.2], [0, 0.5, 0]));
  add('stomach', 'air', clip(ellipsoid([5.6, -2.4, 33.8], [2.9, 3.1, 4.1], [0, 0.5, 0]), () => [-99, -3.8]));
  add('spleen', 'liver', ellipsoid([10, 3.4, 34.6], [1.9, 3.6, 4.4], [0, 0, 0.3]));
  add('kidneys', 'muscle', ellipsoid([6.4, 4.4, 28.6], [2.5, 2.1, 5], [0.12, -0.18, 0.5]));
  add('kidneys', 'muscle', ellipsoid([-6.4, 4.4, 27.2], [2.5, 2.1, 5], [0.12, 0.18, -0.5]));
  add('kidneys', 'fat', ellipsoid([5.5, 3.8, 28.6], [1, 0.7, 2.2]));
  add('kidneys', 'fat', ellipsoid([-5.5, 3.8, 27.2], [1, 0.7, 2.2]));
  add('stomach', 'soft', strut([-3.4, -0.9, 28.4], [7, 1.2, 32], 1.2));
  const random = mulberry32(5);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 5; col++) {
      const center: [number, number, number] = [
        (col - 2) * 4.1 + (random() - 0.5) * 1.6, -4.4 + 1.8 * random() + (Math.abs(col - 2) > 1 ? 1.6 : 0), 14.4 + row * 3.7 + 1.4 * random(),
      ];
      const radii: [number, number, number] = [2 + 0.5 * random(), 1.7 + 0.5 * random(), 1.7 + 0.4 * random()];
      const turn: [number, number, number] = [0.6 * random(), 0.6 * random(), 1.5 * random()];
      add('bowel', 'soft', ellipsoid(center, radii, turn));
      if (random() < 0.45) add('bowel', 'air', ellipsoid([center[0], center[1] - 0.7, center[2]], [1, 0.6, 0.9]));
    }
  }
}

function pelvis(add: Adder): void {
  const blade = (inset: number) => ellipsoid([9, 2, 17.6], [6 - inset, 1.05 - inset, 6.8 - inset], [0.12, 0.28, -0.85]);
  add('pelvis', 'bone', blade(0), true);
  add('pelvis', 'spongiosa', blade(0.35), true);
  add('pelvis', 'bone', ellipsoid([8.9, 1, 9], [3.6, 3.7, 3.7]), true);
  add('pelvis', 'spongiosa', ellipsoid([8.5, 1, 9.4], [2.9, 3.1, 3.1]), true);
  add('pelvis', 'bone', strut([0.7, -5.3, 5.8], [9.2, -1.2, 8.8], 1.1, 0.9), true);
  add('pelvis', 'bone', strut([1, -4.9, 4.8], [6.6, 3.6, 1.6], 0.95, 0.8), true);
  add('pelvis', 'bone', strut([6.2, 4.2, 0.6], [8.4, 2.6, 8.6], 1.6, 1.3), true);
  add('pelvis', 'spongiosa', strut([6.2, 4.2, 1], [8.4, 2.6, 8.2], 1.1, 0.8), true);
  add('pelvis', 'cartilage', ellipsoid([0, -5.2, 5.4], [0.5, 0.9, 1.7]));
  add('femurs', 'cartilage', ellipsoid([9.4, 0.6, 8.4], [2.75, 2.75, 2.75]), true);
  add('femurs', 'bone', strut([9, 0.6, 8.8], [14.6, 1.6, 3.8], 1.7, 1.5), true);
  add('femurs', 'bone', loft([[0, 12.8, 1.2, 1.6, 1.6], [3, 13.3, 1.4, 1.9, 1.9], [5.6, 14, 1.8, 1.7, 1.7], [7.4, 14.4, 2, 0.6, 0.6]]), true);
  add('femurs', 'soft', loft([[0, 12.8, 1.2, 0.8, 0.8], [2.4, 13.2, 1.4, 1, 1], [3.6, 13.5, 1.5, 0.3, 0.3]]), true);
  add('femurs', 'spongiosa', strut([9.2, 0.6, 8.6], [14.2, 1.5, 4.1], 1.3, 1.1), true);
  add('femurs', 'bone', ellipsoid([9.4, 0.6, 8.4], [2.4, 2.4, 2.4]), true);
  add('femurs', 'spongiosa', ellipsoid([9.4, 0.6, 8.4], [2.15, 2.15, 2.15]), true);
  add('bladder', 'soft', ellipsoid([0, -2.6, 11], [4, 3, 2.9]));
  add('bladder', 'water', ellipsoid([0, -2.6, 11], [3.7, 2.7, 2.6]));
  add('rectum', 'soft', loft([[1, 0, 5, 1.4, 1.4], [5, 0, 3.4, 1.8, 1.6], [9, 0, 4, 1.9, 1.7], [13, 0.6, 3.6, 1.8, 1.7], [15, 1.4, 2.4, 1.2, 1.2]]));
  add('rectum', 'air', ellipsoid([0.1, 3, 8.6], [1.1, 0.8, 2.4]));
  add('prostate', 'soft', ellipsoid([0, -0.6, 6.2], [2.3, 1.9, 2]));
}

type Adder = (organ: OrganId, material: MaterialName, slicer: ReturnType<typeof loft>, both?: boolean) => void;

export const TUMORS = {
  brain: { center: [3.4, -2.6, 84.6], radii: [1.7, 1.9, 1.7] },
  lung: { center: [-7, 0.2, 48], radii: [1.9, 1.8, 1.9] },
} as const;

export function buildBody(tumor: TumorSite = null, implant = false): Shape[] {
  const shapes: Shape[] = [];
  const add: Adder = (organ, material, slicer, both) => {
    shapes.push({ organ, material, ...slicer });
    if (both) shapes.push({ organ, material, ...mirror(slicer) });
  };
  add('body', 'soft', loft(TORSO));
  add('body', 'soft', loft(HEAD));
  add('body', 'fat', loft(TORSO, 0.25));
  add('body', 'muscle', loft(TORSO, 1.5));
  add('body', 'muscle', loft(HEAD, 0.4));
  add('body', 'fat', loft([[9, 0, -1, 9.5, 6.6], [16, 0, -1, 11.4, 7.2], [23, 0, -0.6, 11.4, 7.2], [30, 0, 0, 11.4, 7.8], [36, 0, 0.4, 12, 8]]));
  torso(add);
  head(add);
  vessels(add);
  spine(add);
  abdomen(add);
  mediastinum(add);
  pelvis(add);
  if (implant) {
    add('femurs', 'titanium', ellipsoid([9.4, 0.6, 8.4], [1.4, 1.4, 1.4]));
    add('femurs', 'titanium', strut([9.4, 0.6, 8.4], [13.8, 1.5, 4.8], 0.8));
    add('femurs', 'titanium', loft([[0, 12.8, 1.2, 0.7, 0.7], [4, 13.5, 1.5, 1, 1], [6, 13.4, 1.5, 0.9, 0.9]]));
  }
  if (tumor === 'brain' || tumor === 'lung') {
    const { center, radii } = TUMORS[tumor];
    add('tumor', 'soft', ellipsoid([...center], [...radii]));
  }
  return shapes;
}
