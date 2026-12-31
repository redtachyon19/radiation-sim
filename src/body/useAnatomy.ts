import { useEffect, useState } from 'react';
import { loadAnatomy } from './load.ts';
import type { Anatomy, Sex } from './model/anatomy.ts';
import type { PelvisState } from './model/presets.ts';

export function useAnatomy(sex: Sex, pelvis: PelvisState = 'flaccid'): { anatomy: Anatomy | null; failed: boolean } {
  const [anatomy, setAnatomy] = useState<Anatomy | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let here = true;
    setAnatomy(null);
    setFailed(false);
    loadAnatomy(sex, pelvis).then((a) => { if (here) setAnatomy(a); }, () => { if (here) setFailed(true); });
    return () => { here = false; };
  }, [sex, pelvis]);
  return { anatomy, failed };
}
