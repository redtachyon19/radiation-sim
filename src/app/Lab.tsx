import { Suspense, lazy, useEffect, useState } from 'react';
import { BodyCard, type CardLook, type Zone } from '../body/BodyCard.tsx';
import type { Sex } from '../body/model/anatomy.ts';
import type { PelvisSelection } from '../body/model/presets.ts';
import { useAnatomy } from '../body/useAnatomy.ts';
import { usePreset } from '../body/usePreset.ts';

const Scanner = lazy(() => import('../ct/views/Scanner.tsx').then((m) => ({ default: m.Scanner })));
const Planner = lazy(() => import('../therapy/views/Planner.tsx').then((m) => ({ default: m.Planner })));

/** Both simulators, with one body beside them. It stays as it is when the simulator changes. */
export default function Lab({ tab, sex, onSex, pelvis, onPelvis, z, onZ, look, onLook }: {
  tab: 'ct' | 'therapy'; sex: Sex; onSex: (sex: Sex) => void; z: number; onZ: (z: number) => void; look: CardLook; onLook: (look: CardLook) => void;
} & PelvisSelection) {
  const { anatomy, failed } = useAnatomy(sex, pelvis);
  // Shared, so that he moves in every 3D view at once.
  const preset = usePreset(pelvis, onPelvis);
  // What the planner says about the body it treats: the part in reach, or null for the water tank.
  const [zone, setZone] = useState<Zone | null>(null);
  const [tank, setTank] = useState(false);
  const treating = tab === 'therapy';
  useEffect(() => { if (!treating) { setZone(null); setTank(false); } }, [treating]);
  const shared = { sex, pelvis, anatomy, failed, z, look, onLook };
  return (
    <div className="lab bench">
      <BodyCard key={sex} {...shared} look={treating ? { ...look, arms: false } : look} onLook={(l) => onLook({ ...l, arms: look.arms })}
        onSex={onSex} preset={preset} onChange={onZ} line={treating ? 'Slice height' : 'Scan height'} zone={treating ? zone : null} away={treating && tank ? 'The water tank is used instead of the body.' : null} />
      <Suspense fallback={<div className="stage"><p className="loading">Loading…</p></div>}>
        {treating ? <Planner key={sex} {...shared} preset={sex === 'male' ? preset.at : null} onZ={onZ} onPlace={(next, inTank) => { setZone(next); setTank(inTank); }} /> : <Scanner key={sex} {...shared} />}
      </Suspense>
    </div>
  );
}
