import { createContext, lazy, Suspense, useContext, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { revealApp, startupFailed } from '../app/startup.ts';
import { createPortal } from 'react-dom';
import type { Sex } from './model/anatomy.ts';

export const FOCUS: Record<Sex, [number, number, number, number]> = { female: [0, 0, 118, 262], male: [0, -1, 89, 102] };

const BodyScene = lazy(() => import('./rendering/BodyScene.tsx').then((m) => ({ default: m.BodyScene })));
type Props = ComponentProps<typeof BodyScene>;
const Show = createContext<(props: Props) => void>(() => {});
const Container = createContext<HTMLDivElement | null>(null);

// Keep the portal target stable. Moving its DOM node preserves the canvas,
// WebGL context and loaded meshes when the active slot changes.
export function SharedBody({ children }: { children: ReactNode }) {
  const [container] = useState(() => document.createElement('div'));
  const [props, show] = useState<Props | null>(null);
  return (
    <Container.Provider value={container}>
      <Show.Provider value={show}>{children}</Show.Provider>
      {props && createPortal(
        <Suspense fallback={null}><BodyScene key={props.sex} {...props} shared
          onReady={(begin) => { void revealApp(begin); props.onReady?.(); }} onFailure={startupFailed} /></Suspense>, container
      )}
    </Container.Provider>
  );
}

export function BodySlot(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const container = useContext(Container)!;
  const show = useContext(Show);
  useLayoutEffect(() => {
    host.current!.append(container);
    // Scout, Coronal and Methods have no slot. Park the live portal off-DOM.
    return () => container.remove();
  }, [container]);
  useLayoutEffect(() => show(props), [props, show]);
  return <div className="body-slot" ref={host} />;
}
