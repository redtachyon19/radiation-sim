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

export function BodySlot({ paused, ...props }: Props & { paused?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const container = useContext(Container)!;
  const show = useContext(Show);
  useLayoutEffect(() => {
    if (paused) {
      // Keep the outgoing frame visible while the live canvas changes slots.
      const source = container.querySelector('canvas');
      if (!source) return;
      const frame = document.createElement('canvas');
      frame.width = source.width;
      frame.height = source.height;
      frame.getContext('2d')?.drawImage(source, 0, 0);
      const scene = document.createElement('div');
      scene.className = 'scene still-frame';
      scene.append(frame);
      host.current!.append(scene);
      return () => scene.remove();
    }
    host.current!.append(container);
    // Scout, Coronal and Methods have no slot. Park the live portal off-DOM.
    return () => container.remove();
  }, [container, paused]);
  useLayoutEffect(() => { if (!paused) show(props); }, [paused, props, show]);
  return <div className="body-slot" ref={host} />;
}
