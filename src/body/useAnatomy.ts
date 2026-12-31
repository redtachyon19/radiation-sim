import { useEffect, useState } from 'react';
import { loadAnatomy } from './load.ts';
import type { Anatomy, Sex } from './model/anatomy.ts';
import type { PelvisState } from './model/presets.ts';

export function useAnatomy(sex: Sex, pelvis: PelvisState = 'flaccid'): { anatomy: Anatomy | null; failed: boolean } {
  const key = `${sex} ${pelvis}`;
  const [found, setFound] = useState<{ key: string; anatomy: Anatomy | null } | null>(null);
  useEffect(() => {
    let here = true;
    loadAnatomy(sex, pelvis).then((anatomy) => { if (here) setFound({ key, anatomy }); }, () => { if (here) setFound({ key, anatomy: null }); });
    return () => { here = false; };
  }, [key]);
  // Right after a change this still holds the body from before, which must not pass for the new one.
  const mine = found?.key === key ? found : null;
  return { anatomy: mine?.anatomy ?? null, failed: mine !== null && mine.anatomy === null };
}
