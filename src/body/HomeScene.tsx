import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import { SphereGeometry } from 'three';
import { caseById, tumorSite } from '../therapy/model/cases.ts';
import { beamSurfaces } from '../therapy/rendering/beams.ts';
import { ACCENT, SECOND } from '../shared/theme.ts';
import { EXTENT } from './model/anatomy.ts';
import { BodySlot } from './SharedBody.tsx';
import type { Extra } from './rendering/BodyScene.tsx';

export type Preview = 'ct' | 'therapy' | null;
const THIGH_HEIGHT = 65; // cm above the soles, independent of the lab slice.
const BEAM_MS = 320;
const BEAMS = [{ margin: 0.8, opacity: 0.14 }, { margin: -1.2, opacity: 0.5 }];
const RING = [{ height: 5, opacity: 0.2 }, { height: 0.5, opacity: 0.95 }];
const SIDES = 96;

function ring(z: number, radius: number): Extra[] {
  const walls = RING.map(({ height, opacity }): Extra => {
    const positions = new Float32Array(SIDES * 6);
    for (let i = 0; i < SIDES; i++) {
      const t = (2 * Math.PI * i) / SIDES;
      const [x, y] = [radius * Math.cos(t), radius * Math.sin(t)];
      positions.set([x, y, z - height / 2, x, y, z + height / 2], i * 6);
    }
    const indices = new Uint32Array(SIDES * 6);
    for (let i = 0; i < SIDES; i++) {
      const [a, b] = [2 * i, 2 * ((i + 1) % SIDES)];
      indices.set([a, b, a + 1, b, b + 1, a + 1], i * 6);
    }
    return { id: `ring-${height}`, surface: { positions, indices }, color: ACCENT, opacity };
  });
  const rim = Array.from({ length: SIDES }, (_, i) => (2 * Math.PI * i) / SIDES);
  const slice = { positions: Float32Array.from([0, 0, z, ...rim.flatMap((t) => [radius * Math.cos(t), radius * Math.sin(t), z])]), indices: Uint32Array.from(rim.flatMap((_, i) => [0, i + 1, ((i + 1) % SIDES) + 1])) };
  return [{ id: 'slice', surface: slice, color: ACCENT, opacity: 0.16 }, ...walls];
}

const GLOW = [{ radius: 3.2, opacity: 0.25 }, { radius: 1.7, opacity: 0.95 }];

const glow = ([x, y, z]: readonly [number, number, number], lung: boolean): Extra[] => (lung ? [{ radius: 4.8, opacity: 0.68 }] : GLOW).map(({ radius, opacity }) => {
  const ball = new SphereGeometry(radius, 32, 20).translate(x, y, z);
  return { id: `glow-${radius}`, surface: { positions: ball.attributes.position.array as Float32Array, indices: Uint32Array.from(ball.index!.array) }, color: lung ? '#ff9a24' : SECOND, opacity, plain: true, halo: lung };
});

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function HomeScene({ preview, z, sex, visible, selected, ...rest }: { preview: Preview; z: number } & ComponentProps<typeof BodySlot>) {
  const treated = caseById(sex, sex === 'female' ? 'lung' : 'prostate');
  const beams = useMemo(() => treated.beams.photon.map((b) => BEAMS.flatMap(({ margin, opacity }) => beamSurfaces(treated.isocenter, [b], margin).map((x) => ({ ...x, color: ACCENT, opacity })))), [treated]);
  const target = useMemo(() => glow(treated.isocenter, treated.id === 'lung'), [treated]);
  const [cut, setCut] = useState<number | null>(null);
  const [fired, setFired] = useState(0);
  useEffect(() => {
    setCut(null);
    setFired(0);
    if (!preview) return;
    const end = sex === 'female' ? THIGH_HEIGHT : z;
    if (still()) { if (preview === 'ct') setCut(end); else setFired(beams.length); return; }
    const from = EXTENT[sex][1];
    const start = performance.now();
    let id = requestAnimationFrame(function step(now) {
      const t = Math.max(0, now - start);
      const k = Math.min(1, t / (sex === 'female' ? 2100 : 1500));
      const elapsed = t - (treated.id === 'lung' ? 520 : 0);
      const shots = elapsed < 0 ? 0 : Math.min(beams.length, 1 + Math.floor(elapsed / BEAM_MS));
      if (preview === 'ct') setCut(from + (end - from) * k * k * (3 - 2 * k)); else setFired(shots);
      if (preview === 'ct' ? k < 1 : shots < beams.length) id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [preview, z, sex, beams, treated]);

  const treating = preview === 'therapy';
  const goal = useMemo(() => ({ organ: treated.target, title: '' }), [treated]);
  const withTarget = useMemo(() => new Set([...visible, treated.target]), [visible, treated]);
  const extras = useMemo(() => (cut !== null ? ring(cut, sex === 'female' ? 41 : 25) : treating ? [...beams.slice(0, fired).flat(), ...target] : []), [cut, beams, fired, target, treating, sex]);
  return <BodySlot {...rest} sex={sex} tumor={tumorSite(treated.id)} raised={preview !== null} lungCenter={treating && treated.id === 'lung' ? treated.isocenter : undefined} extras={extras} visible={treating ? withTarget : visible} selected={treating ? goal : selected} />;
}
