import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { BodyCard, type CardLook, type Spot, type Zone } from '../body/BodyCard.tsx';
import type { Sex } from '../body/model/anatomy.ts';
import type { PelvisSelection } from '../body/model/presets.ts';
import { loadAnatomy } from '../body/load.ts';
import { useAnatomy } from '../body/useAnatomy.ts';
import type { Flight } from '../body/Body.tsx';
import { usePreset } from '../body/usePreset.ts';

const scanner = () => import('../ct/views/Scanner.tsx').then((m) => ({ default: m.Scanner }));
const planner = () => import('../therapy/views/Planner.tsx').then((m) => ({ default: m.Planner }));
const Scanner = lazy(scanner);
const Planner = lazy(planner);

export function preloadLabs(sex: Sex, pelvis: PelvisSelection['pelvis']) {
  return Promise.allSettled([scanner(), planner(), loadAnatomy(sex, pelvis)]);
}

export default function Lab({ tab, sex, onSex, pelvis, onPelvis, z, onZ, look, onLook, flight, onFlight }: {
  tab: 'ct' | 'therapy'; sex: Sex; onSex: (sex: Sex) => void; z: number; onZ: (z: number) => void; look: CardLook; onLook: (look: CardLook) => void;
  flight: Flight | null; onFlight: (to: Flight['to']) => void;
} & PelvisSelection) {
  const { anatomy, failed } = useAnatomy(sex, pelvis);
  const preset = usePreset(pelvis, onPelvis);
  const [zone, setZone] = useState<Zone | null>(null);
  const [tank, setTank] = useState(false);
  const treating = tab === 'therapy';
  useEffect(() => { if (!treating) { setZone(null); setTank(false); } }, [treating]);
  const shared = { sex, pelvis, anatomy, failed, z, look, onLook };
  const lab = useRef<HTMLDivElement>(null);
  const target = (spot: Spot) => {
    if (!flight || !lab.current) return;
    const style = lab.current.style;
    // If a resize retargets the glide, continue from the current opacity.
    if (flight.returning) {
      if (!flight.to) onFlight({ ...spot, fade: (k) => style.setProperty('--glide', String(1 - k)) });
      return;
    }
    const start = Number(style.getPropertyValue('--glide'));
    onFlight({ ...spot, fade: (k) => style.setProperty('--glide', String(start + (1 - start) * k)) });
  };
  return (
    <div ref={lab} inert={!!flight} className={`lab bench ${flight?.returning ? 'departing' : flight ? 'arriving' : ''}`}>
      <BodyCard key={sex} {...shared} waiting={!!flight && (!flight.returning || !!flight.to)} returning={!!flight?.returning} onSpot={target} look={treating ? { ...look, arms: false } : look} onLook={(l) => onLook({ ...l, arms: look.arms })}
        onSex={onSex} preset={preset} onChange={onZ} line={treating ? 'Slice height' : 'Scan height'} zone={treating ? zone : null} away={treating && tank ? 'The water tank is used instead of the body.' : null} />
      <Suspense fallback={<div className="stage">{!flight && <p className="loading">Loading…</p>}</div>}>
        {treating ? <Planner key={sex} {...shared} preset={sex === 'male' ? preset.at : null} onZ={onZ} onPlace={(next, inTank) => { setZone(next); setTank(inTank); }} /> : <Scanner key={sex} {...shared} />}
      </Suspense>
    </div>
  );
}
