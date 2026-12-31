import { lazy, Suspense, useEffect, useState } from 'react';
import type { CardLook } from '../body/BodyCard.tsx';
import { SEXES, type Sex } from '../body/model/anatomy.ts';
import type { PelvisState } from '../body/model/presets.ts';
import { START } from '../ct/model/settings.ts';
import { Segmented } from '../shared/controls.tsx';
import { TABS, parseRoute } from './routes.ts';

const Body = lazy(() => import('../body/Body.tsx'));
const Lab = lazy(() => import('./Lab.tsx'));
const ScannerMethods = lazy(() => import('../ct/views/Methods.tsx').then((m) => ({ default: m.Methods })));
const PlannerMethods = lazy(() => import('../therapy/views/Methods.tsx').then((m) => ({ default: m.Methods })));

export function App() {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const f = () => setRoute(parseRoute(location.hash));
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [route.tab, route.page]);
  const [sex, setSex] = useState<Sex>('female');
  // The line and the look of the body card are kept here, so they survive a visit to another page.
  const [z, setZ] = useState(START.female);
  const [look, setLook] = useState<CardLook>({ view: 'scout', titanium: false, arms: false });
  const chooseSex = (next: Sex) => { if (next !== sex) { setSex(next); setZ(START[next]); } };
  const [pelvis, onPelvis] = useState<PelvisState>('flaccid');
  const tab = TABS.find((t) => t.id === route.tab)!;
  const full = route.page !== 'methods';

  return (
    <div className={`app ${full ? 'app-full' : ''}`}>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <header className="top">
        <a className="brand" href="#/">
          <svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4">
            <circle cx="16" cy="16" r="12.5" /><ellipse cx="16" cy="16" rx="7" ry="4.6" /><path d="M16 3.5v7.9" strokeLinecap="round" />
          </svg>
          <span>Radiation Sim</span>
        </a>
        <nav className="sims" aria-label="Sections">
          {/* The anatomy opens from the body card, so it is listed only while it is open. */}
          {TABS.filter((t) => t.id !== 'body' || route.tab === 'body').map((t) => <a key={t.id} href={`#/${t.id}`} aria-current={route.tab === t.id ? 'true' : undefined}>{t.name}</a>)}
        </nav>
        {/* The simulators have this switch under the body card. */}
        {route.tab === 'body' && (
          <div className="who"><Segmented<Sex> label="Digital body" value={sex} options={SEXES} onChange={chooseSex} /></div>
        )}
        {tab.pages.length > 0 && (
          <nav className="pages top-right" aria-label={`${tab.name} pages`}>
            {tab.pages.map(([id, label]) => <a key={id} href={`#/${tab.id}/${id}`} aria-current={route.page === id ? 'page' : undefined}>{label}</a>)}
          </nav>
        )}
      </header>
      <main id="main" tabIndex={-1}>
        <Suspense fallback={<p className="loading">Loading…</p>}>
          {route.tab === 'body' && <Body pelvis={pelvis} onPelvis={onPelvis} key={sex} sex={sex} />}
          {route.tab !== 'body' && (full
            ? <Lab tab={route.tab} sex={sex} onSex={chooseSex} pelvis={pelvis} onPelvis={onPelvis} z={z} onZ={setZ} look={look} onLook={setLook} />
            : route.tab === 'ct' ? <ScannerMethods /> : <PlannerMethods />)}
        </Suspense>
      </main>
      <footer className="model-card"><span>Educational models, not for medical use.</span><a href="https://github.com/redtachyon19/radiation-sim">Source code and credits on GitHub</a></footer>
    </div>
  );
}
