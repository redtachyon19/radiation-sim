const CARDS = [
  { id: 'body', step: 'The patient', name: 'Body', text: 'A digital woman with more than 900 separate parts and real tissue data, and a male pelvis. Rotate them, peel off layers and cut through.', small: 'Anatomy and tissue physics' },
  { id: 'ct', step: 'See inside', name: 'CT scanner', text: 'Send X-rays through the body from hundreds of angles, then compute the picture inside from what comes out.', small: 'Image reconstruction' },
  { id: 'therapy', step: 'Treat', name: 'Radiation therapy', text: 'Aim photon or proton beams at a tumor, and see how much dose the organs around it receive.', small: 'Dose calculation and Monte Carlo' },
];

export function Home() {
  return (
    <div className="home">
      <h1>See inside a body with radiation, then treat it</h1>
      <p className="lede">Hospitals use radiation twice: to find a tumor and to destroy it. This project simulates both on the same digital bodies, live in your browser.</p>
      <ul className="cards">
        {CARDS.map((c) => (
          <li key={c.id}><a href={`#/${c.id}`}>
            <img src={`./home/${c.id}.png`} alt="" width="640" height="400" />
            <span className="step">{c.step}</span><h2>{c.name}</h2><p>{c.text}</p><small>{c.small}</small>
          </a></li>
        ))}
      </ul>
    </div>
  );
}
