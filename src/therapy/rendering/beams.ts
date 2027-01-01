import type { Extra } from '../../body/rendering/BodyScene.tsx';
import { INK } from '../../shared/theme.ts';
import type { Beam, Vec3 } from '../model/beam.ts';

export function beamSurfaces([x, y, z]: Vec3, beams: Beam[], margin: number): Extra[] {
  const half = 2 + margin;
  return beams.filter((b) => b.weight > 0).map((b, i): Extra => {
    const t = (b.angle * Math.PI) / 180;
    const corner = (s: number, along: number, k: number): number[] => {
      const r = half * (1 - along / 100);
      const [p, q] = [[-1, -1], [1, -1], [1, 1], [-1, 1]][k];
      return [x + Math.sin(t) * along + s * p * r * Math.cos(t), y - Math.cos(t) * along + s * p * r * Math.sin(t), z + q * r];
    };
    const positions = Float32Array.from([...[0, 1, 2, 3].flatMap((k) => corner(1, 45, k)), ...[0, 1, 2, 3].flatMap((k) => corner(1, -2, k))]);
    const indices = Uint32Array.from([0, 1, 2, 3].flatMap((k) => { const n = (k + 1) % 4; return [k, n, k + 4, n, n + 4, k + 4]; }));
    return { id: `beam-${i}`, surface: { positions, indices }, color: INK, opacity: 0.12 };
  });
}
