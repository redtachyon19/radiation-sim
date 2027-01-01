import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BodyCard, type CardLook, type Zone } from '../body/BodyCard.tsx';
import type { Sex } from '../body/model/anatomy.ts';
import type { PelvisSelection } from '../body/model/presets.ts';
import { loadAnatomy } from '../body/load.ts';
import { useAnatomy } from '../body/useAnatomy.ts';
import { usePreset } from '../body/usePreset.ts';

const scanner = () => import('../ct/views/Scanner.tsx').then((m) => ({ default: m.Scanner }));
const planner = () => import('../therapy/views/Planner.tsx').then((m) => ({ default: m.Planner }));
const Scanner = lazy(scanner);
const Planner = lazy(planner);

export function preloadLabs(sex: Sex, pelvis: PelvisSelection['pelvis'], preloadVolume: boolean) {
  return Promise.allSettled([scanner(), planner(), preloadVolume && loadAnatomy(sex, pelvis)]);
}

export default function Lab({ tab, sex, onSex, pelvis, onPelvis, z, onZ, look, onLook, arriving, departing, onDeparted }: {
  tab: 'ct' | 'therapy'; sex: Sex; onSex: (sex: Sex) => void; z: number; onZ: (z: number) => void; look: CardLook; onLook: (look: CardLook) => void;
  arriving: boolean; departing: boolean; onDeparted: () => void;
} & PelvisSelection) {
  const { anatomy, failed } = useAnatomy(sex, pelvis);
  const preset = usePreset(pelvis, onPelvis);
  const [zone, setZone] = useState<Zone | null>(null);
  const [tank, setTank] = useState(false);
  const treating = tab === 'therapy';
  useEffect(() => { if (!treating) { setZone(null); setTank(false); } }, [treating]);
  const shared = { sex, pelvis, anatomy, failed, z, look, onLook };
  const lab = useRef<HTMLDivElement>(null);
  // Start partway through the 440 ms home exit. Keep fading after it unmounts.
  useLayoutEffect(() => {
    if (!arriving) return;
    const fade = lab.current!.animate([{ opacity: 0 }, { opacity: 1 }],
      { delay: 220, duration: 380, easing: 'ease-out', fill: 'backwards' });
    return () => fade.cancel();
  }, [departing]);
  useLayoutEffect(() => {
    if (!departing) return;
    const panel = lab.current!;
    const fade = panel.animate(
      [{ opacity: getComputedStyle(panel).opacity }, { opacity: 0 }],
      { duration: 380, easing: 'ease-in', fill: 'both' },
    );
    fade.onfinish = onDeparted;
    return () => fade.cancel();
  }, [departing]);
  return (
    <div ref={lab} inert={arriving || departing} className={`lab bench ${departing ? 'departing' : arriving ? 'arriving' : ''}`}>
      <BodyCard key={sex} {...shared} departing={departing} look={treating ? { ...look, arms: false } : look} onLook={(l) => onLook({ ...l, arms: look.arms })}
        onSex={onSex} preset={preset} onChange={onZ} line={treating ? 'Slice height' : 'Scan height'} zone={treating ? zone : null} away={treating && tank ? 'The water tank is used instead of the body.' : null} />
      <Suspense fallback={<div className="stage">{!arriving && !departing && <p className="loading">Loading…</p>}</div>}>
        {treating ? <Planner key={sex} {...shared} preset={sex === 'male' ? preset.at : null} onZ={onZ} onPlace={(next, inTank) => { setZone(next); setTank(inTank); }} /> : <Scanner key={sex} {...shared} />}
      </Suspense>
    </div>
  );
}
