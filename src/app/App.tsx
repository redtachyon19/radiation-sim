import { lazy, Suspense, useEffect, useState } from 'react';
import { useAnatomy } from '../body/useAnatomy.ts';
import { Experiments, Home } from './Home.tsx';
import { parseRoute } from './routes.ts';

const Patient = lazy(() => import('../patient/Patient.tsx'));
const Scanner = lazy(() => import('../ct/views/Scanner.tsx').then((m) => ({ default: m.Scanner })));
const Tank = lazy(() => import('../therapy/views/Treatment.tsx').then(({ Treatment, startingRequest }) => ({
  default: function Tank() {
    const { anatomy, failed } = useAnatomy('male');
    const [request, setRequest] = useState(() => startingRequest('male', 'water'));
    if (!anatomy) return <p className="loading">{failed ? 'This could not be loaded. Reload the page to try again.' : 'Loading…'}</p>;
    return <Treatment anatomy={anatomy} request={request} onRequest={setRequest} mode="tank" />;
  },
})));
const ScanMethods = lazy(() => import('../ct/views/Methods.tsx').then((m) => ({ default: m.Methods })));
const DoseMethods = lazy(() => import('../therapy/views/Methods.tsx').then((m) => ({ default: m.Methods })));

export function App() {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const f = () => setRoute(parseRoute(location.hash));
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  const { page } = route;
  const place = page === 'patient' ? `${route.patient.id}/${route.step}` : page === 'how' ? route.part : page;
  useEffect(() => { window.scrollTo(0, 0); }, [place]);
  const full = page === 'patient' || page === 'scanner' || page === 'tank';
  const tabs = [
    ['#/', 'Patients', page === 'home' || page === 'patient'],
    ['#/experiments', 'Experiments', page === 'experiments' || page === 'scanner' || page === 'tank'],
    ['#/how/scan', 'How it works', page === 'how'],
  ] as const;

  return (
    <div className={`app ${full ? 'app-full' : ''}`}>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <header className="top">
        <a className="brand" href="#/">
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M3 9l9.5 4.6M29 9l-9.5 4.6M16 30V20" /><circle cx="16" cy="15.5" r="4.2" fill="currentColor" stroke="none" />
          </svg>
          Radiation Sim
        </a>
        <nav aria-label="Sections">{tabs.map(([href, name, on]) => <a key={href} href={href} aria-current={on ? 'true' : undefined}>{name}</a>)}</nav>
      </header>
      <main id="main" tabIndex={-1}>
        {page === 'home' && <Home />}
        {page === 'experiments' && <Experiments />}
        <Suspense fallback={<p className="loading">Loading…</p>}>
          {page === 'patient' && <Patient key={route.patient.id} patient={route.patient} step={route.step} />}
          {page === 'scanner' && <Scanner key={route.preset} start={route.preset} />}
          {page === 'tank' && <Tank />}
          {page === 'how' && (
            <>
              <nav className="parts" aria-label="Topics">
                <a href="#/how/scan" aria-current={route.part === 'scan' ? 'page' : undefined}>Scanning</a><a href="#/how/dose" aria-current={route.part === 'dose' ? 'page' : undefined}>Treating</a>
              </nav>
              {route.part === 'scan' ? <ScanMethods /> : <DoseMethods />}
            </>
          )}
        </Suspense>
      </main>
    </div>
  );
}
