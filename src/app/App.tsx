import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { revealApp } from './startup.ts';
import { compactModel, loadModel } from '../body/modelQuality.ts';
import { Segmented } from '../shared/controls.tsx';
import { SharedBody } from '../body/SharedBody.tsx';
import type { CardLook } from '../body/BodyCard.tsx';
import type { Sex } from '../body/model/anatomy.ts';
import type { PelvisState } from '../body/model/presets.ts';
import { START } from '../ct/model/settings.ts';
import { TABS, parseRoute } from './routes.ts';

const Body = lazy(() => import('../body/Body.tsx'));
const Lab = lazy(() => import('./Lab.tsx'));
const ScannerMethods = lazy(() => import('../ct/views/Methods.tsx').then((m) => ({ default: m.Methods })));
const PlannerMethods = lazy(() => import('../therapy/views/Methods.tsx').then((m) => ({ default: m.Methods })));

export function App() {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  const [look, setLook] = useState<CardLook>({ view: 'body', titanium: false, arms: false });
  const [flight, setFlight] = useState<'leaving' | 'returning' | { departing: 'ct' | 'therapy' } | null>(null);
  const currentRoute = useRef(route);
  currentRoute.current = route;
  useEffect(() => {
    const f = () => {
      const next = parseRoute(location.hash);
      const lab = (next.tab === 'ct' || next.tab === 'therapy') && next.page !== 'methods';
      const previous = currentRoute.current;
      const entering = previous.tab === 'home' && lab;
      const returning = next.tab === 'home' && previous.page !== 'methods' &&
        (previous.tab === 'ct' || previous.tab === 'therapy') ? previous.tab : null;
      if (entering) setLook((look) => ({ ...look, view: 'body' }));
      const flies = (entering || returning) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      setFlight(flies ? (returning ? { departing: returning } : 'leaving') : null);
      setRoute(next);
    };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [route.tab, route.page]);
  const [sex, setSex] = useState<Sex>('female');
  const [z, setZ] = useState(START.female);
  const chooseSex = (next: Sex) => { if (next !== sex) { setSex(next); setZ(START[next]); } };
  const [pelvis, onPelvis] = useState<PelvisState>('flaccid');
  const departing = typeof flight === 'object' ? flight?.departing : undefined;
  const tab = TABS.find((t) => t.id === (departing ?? route.tab));
  const body = route.tab === 'home' || route.tab === 'body';
  const labTab = departing ?? (route.tab === 'ct' || route.tab === 'therapy' ? route.tab : null);
  const exiting = flight === 'leaving';
  const full = route.page !== 'methods';
  useEffect(() => { if (!full) void revealApp(); }, [full]);
  useEffect(() => {
    if (route.tab === 'ct' || route.tab === 'therapy') void import('../body/Body.tsx');
    if (route.tab === 'home') void import('./Lab.tsx').then((m) => m.preloadLabs(sex, pelvis, !compactModel));
  }, [route.tab, sex, pelvis]);

  return (
    <div className={`app ${full ? 'app-full' : ''}`}>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      {(route.tab !== 'home' || departing) && (
        <header className={`top ${body || exiting ? 'top-home' : ''}`}>
          <a className="brand" href="#/">
            <svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4">
              <circle cx="16" cy="16" r="12.5" /><ellipse cx="16" cy="16" rx="7" ry="4.6" /><path d="M16 3.5v7.9" strokeLinecap="round" />
            </svg>
            <span>Radiation Sim</span>
          </a>
          {tab && tab.pages.length > 0 && (
            <nav inert={exiting || !!departing} className={`pages top-right ${departing ? 'departing' : ''}`} aria-label={`${tab.name} pages`}>
              {tab.pages.map(([id, label]) => <a key={id} href={`#/${tab.id}/${id}`} aria-current={route.page === id ? 'page' : undefined}>{label}</a>)}
            </nav>
          )}
        </header>
      )}
      <main id="main" tabIndex={-1}>
        <SharedBody>
          <Suspense fallback={<p className="loading">Loading…</p>}>
            {(body || exiting) && <Body labFading={!!departing} flight={departing ? 'returning' : typeof flight === 'string' ? flight : null} onLanded={() => setFlight(null)} exploring={route.tab === 'body'} pelvis={pelvis} onPelvis={onPelvis} key={sex} sex={sex} onSex={chooseSex} z={z} />}
            {labTab && (full
              ? <Suspense fallback={flight ? null : <p className="loading">Loading…</p>}><Lab tab={labTab} sex={sex} onSex={chooseSex} pelvis={pelvis} onPelvis={onPelvis} z={z} onZ={setZ} look={look} onLook={setLook} arriving={exiting} departing={!!departing} onDeparted={() => setFlight('returning')} /></Suspense>
              : route.tab === 'ct' ? <ScannerMethods /> : <PlannerMethods />)}
          </Suspense>
        </SharedBody>
        {route.tab === 'home' && (
          <div inert={!!flight} className="model-detail" title="Changing model detail reloads the page">
            <Segmented label="Model detail" named value={compactModel ? 'light' : 'full'}
              options={[['light', 'Light'], ['full', 'Full']]} onChange={loadModel} />
          </div>
        )}
      </main>
      <footer className="model-card"><span>Educational models, not for medical use.</span><a href="https://github.com/redtachyon19/radiation-sim">Source code and credits on GitHub</a></footer>
    </div>
  );
}
