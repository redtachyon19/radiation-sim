import { lazy, Suspense, useEffect, useState } from 'react';
import type { Sex } from '../body/model/anatomy.ts';
import type { PelvisState } from '../body/model/presets.ts';
import { Home } from './Home.tsx';
import { Segmented } from '../shared/controls.tsx';
import { TABS, parseRoute } from './routes.ts';

const Body = lazy(() => import('../body/Body.tsx'));
const Scanner = lazy(() => import('../ct/views/Scanner.tsx').then((m) => ({ default: m.Scanner })));
const ScannerMethods = lazy(() => import('../ct/views/Methods.tsx').then((m) => ({ default: m.Methods })));
const Planner = lazy(() => import('../therapy/views/Planner.tsx').then((m) => ({ default: m.Planner })));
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
  const [pelvis, onPelvis] = useState<PelvisState>('flaccid');
  const tab = TABS.find((t) => t.id === route.tab);
  const full = tab && route.page !== 'methods';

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
          {TABS.map((t) => <a key={t.id} href={`#/${t.id}`} aria-current={route.tab === t.id ? 'true' : undefined}>{t.name}</a>)}
        </nav>
        {full && (
          <div className="who"><Segmented<Sex> label="Digital body" value={sex} options={[['female', 'Woman'], ['male', 'Male pelvis']]} onChange={setSex} /></div>
        )}
        {tab && tab.pages.length > 0 && (
          <nav className="pages top-right" aria-label={`${tab.name} pages`}>
            {tab.pages.map(([id, label]) => <a key={id} href={`#/${tab.id}/${id}`} aria-current={route.page === id ? 'page' : undefined}>{label}</a>)}
          </nav>
        )}
      </header>
      <main id="main" tabIndex={-1}>
        {route.tab === null && <Home />}
        <Suspense fallback={<p className="loading">Loading…</p>}>
          {route.tab === 'body' && <Body pelvis={pelvis} onPelvis={onPelvis} key={sex} sex={sex} />}
          {route.tab === 'ct' && (route.page === 'methods' ? <ScannerMethods /> : <Scanner pelvis={pelvis} onPelvis={onPelvis} key={sex} sex={sex} />)}
          {route.tab === 'therapy' && (route.page === 'methods' ? <PlannerMethods /> : <Planner key={sex} sex={sex} />)}
        </Suspense>
      </main>
      <footer className="model-card">Educational models, not for medical use. Bodies adapted from BodyParts3D, © The Database Center for Life Science, <a href="https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en">CC BY-SA 2.1 JP</a>. Female skin from the Panam Palmer model by <a href="https://x.com/KenjjooNSFW">Kenjjoo</a>, used with permission. Male skin from the Jason Duval model. Both fitted with <a href="https://github.com/makehumancommunity/makehuman">MakeHuman</a>, CC0. Female organs from the <a href="https://humanatlas.io">Human Reference Atlas</a>, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</footer>
    </div>
  );
}
