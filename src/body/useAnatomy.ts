import { useEffect, useState } from 'react';
import { loadAnatomy } from './load.ts';
import type { Anatomy, Sex } from './model/anatomy.ts';

export function useAnatomy(sex: Sex): { anatomy: Anatomy | null; failed: boolean } {
  const [anatomy, setAnatomy] = useState<Anatomy | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let here = true;
    loadAnatomy(sex).then((a) => { if (here) setAnatomy(a); }, () => { if (here) setFailed(true); });
    return () => { here = false; };
  }, [sex]);
  return { anatomy, failed };
}
