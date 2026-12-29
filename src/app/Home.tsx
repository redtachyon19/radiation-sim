import { PATIENTS } from '../patient/patients.ts';

export const EXPERIMENTS = [
  { href: '#/experiments/scanner/few-views', name: 'How few angles are enough?', text: 'A scan from 60 angles instead of 720, and a slower method that rescues it.' },
  { href: '#/experiments/scanner/low-dose', name: 'What does a gentler scan cost?', text: 'A twentieth of the X-rays, taken through the shoulders where it hurts most.' },
  { href: '#/experiments/scanner/implant', name: 'Why does metal ruin a scan?', text: 'A titanium hip blocks nearly every X-ray that meets it.' },
  { href: '#/experiments/water', name: 'Where does a beam leave its dose?', text: 'Photons and protons fired into plain water, side by side.' },
];

export function Home() {
  return (
    <div className="home">
      <header>
        <h1>Kill the tumor. Spare the patient.</h1>
        <p>Radiation can show you a tumor and destroy it. Choose a patient, find the tumor on a scan, then aim the beams yourself. Every image and dose is calculated live in your browser.</p>
      </header>
      <ul className="patients">
        {PATIENTS.filter((p) => p.listed).map((p) => (
          <li key={p.id}><a href={`#/patient/${p.id}/problem`}>
            <img src={`./home/${p.id}.png`} alt="" width="800" height="500" />
            <div><h2>{p.name}</h2><p>{p.teaser}</p></div>
          </a></li>
        ))}
      </ul>
      <section className="more">
        <h2>Or break something on purpose</h2>
        <ExperimentList />
      </section>
      <p className="small">An educational simulation on digital bodies. Not for medical use. The <a href="https://github.com/redtachyon19/radiation-sim">source code</a> is on GitHub.</p>
    </div>
  );
}

export const ExperimentList = () => (
  <ul className="experiments">{EXPERIMENTS.map((e) => <li key={e.href}><a href={e.href}><b>{e.name}</b><span>{e.text}</span></a></li>)}</ul>
);

export function Experiments() {
  return (
    <div className="home">
      <header><h1>Experiments</h1><p>No patient, no goals. Each one takes a single idea and pushes it until something goes wrong.</p></header>
      <ExperimentList />
    </div>
  );
}
