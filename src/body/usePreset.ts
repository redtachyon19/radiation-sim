import { useEffect, useRef, useState } from 'react';
import type { PelvisSelection, PelvisState } from './model/presets.ts';

/** The chosen preset, and where the body is on its way there: 0 is the Flaccid preset and 1 is the Erect preset. It takes about a second, starting and ending softly. */
export function usePreset(chosen: PelvisState, setChosen: PelvisSelection['onPelvis']) {
  const [at, setAt] = useState(chosen === 'erect' ? 1 : 0);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const choose = (preset: PelvisState) => {
    setChosen(preset);
    cancelAnimationFrame(frame.current);
    const [from, goal] = [at, preset === 'erect' ? 1 : 0];
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setAt(goal); return; }
    const begin = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, now - begin) / 1100);
      setAt(from + (goal - from) * t * t * (3 - 2 * t));
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  return { chosen, at, choose };
}
