const CARDS = [
  { id: 'body', step: 'The patient', name: 'Body', text: 'A digital body from head to pelvis, built from real tissue data. Rotate it, peel off layers and cut through it.', small: 'Anatomy and tissue physics' },
  { id: 'ct', step: 'See inside', name: 'CT scanner', text: 'Send X-rays through the body from hundreds of angles, then compute the picture inside from what comes out.', small: 'Image reconstruction' },
  { id: 'therapy', step: 'Treat', name: 'Radiation therapy', text: 'Aim photon or proton beams at a tumor, and see how much dose the organs around it receive.', small: 'Dose calculation and Monte Carlo' },
];

export function Home() {
  return (
    <div className="home">
      <h1>See inside a body with radiation, then treat it</h1>
      <p className="lede">Hospitals use radiation twice: to find a tumor and to destroy it. This project simulates both on the same digital body, live in your browser.</p>
      <ul className="cards">
        {CARDS.map((c) => (
          <li key={c.id}><a href={`#/${c.id}`}>
            <img src={`./home/${c.id}.png`} alt="" width="640" height="400" />
            <span className="step">{c.step}</span><h2>{c.name}</h2><p>{c.text}</p><small>{c.small}</small>
          </a></li>
        ))}
      </ul>
      <p className="hint">The body has no arms or legs yet. They appear in grey, marked as work in progress.</p>
    </div>
  );
}
