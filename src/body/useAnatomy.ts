import { useEffect, useState } from 'react';
import { loadAnatomy } from './load.ts';
import type { Anatomy } from './model/anatomy.ts';

export function useAnatomy(): { anatomy: Anatomy | null; failed: boolean } {
  const [anatomy, setAnatomy] = useState<Anatomy | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let here = true;
    loadAnatomy().then((a) => { if (here) setAnatomy(a); }, () => { if (here) setFailed(true); });
    return () => { here = false; };
  }, []);
  return { anatomy, failed };
}
