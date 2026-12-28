import { Eq, M, MethodsPage, Table } from '../../shared/prose.tsx';
import results from '../../../results/ct.json' with { type: 'json' };
import reference from '../../../results/ct-reference.json' with { type: 'json' };

export function Methods() {
  return (
    <MethodsPage title="How the CT scanner works" sections={[['idea', 'The idea'], ['measure', 'Measuring'], ['direct', 'Direct method'], ['iterative', 'Iterative method'], ['faults', 'What goes wrong'], ['check', 'Accuracy'], ['limits', 'Limits']]}>
      <h2 id="idea">The idea</h2>
      <p>One X-ray picture flattens a body: everything along a ray lands on the same spot. CT takes hundreds of pictures from all around and works out the only cross-section that explains them all.</p>
      <h2 id="measure">Measuring</h2>
      <p>Each ray is followed exactly through the body, which gives the length <M>{'L_m'}</M> it travels in each material. The detector then receives</p>
      <Eq label="Detected signal as a weighted sum over energies" tex={String.raw`I=\sum_E w(E)\,\exp\!\Big(-\sum_m \mu_m(E)\,L_m\Big)`} />
      <p>Here <M>{String.raw`\mu_m(E)`}</M> says how strongly a material absorbs X-rays of energy <M>E</M>, from NIST tables, and <M>{'w(E)'}</M> is the mix of energies leaving the tube. The number of photons that arrive is random, which gives the image its grain.</p>
      <h2 id="direct">Direct method</h2>
      <p>Filtered backprojection smears each measurement back across the image along the rays it came from. Smearing alone gives a blur, so every measurement is first sharpened with a filter that boosts fine detail.</p>
      <Eq label="Fan-beam filtered backprojection" tex={String.raw`\mu(x,y)=\frac12\int_0^{2\pi}\frac{D^2}{(D+t)^2}\;\big[\,p'_\beta * h\,\big](s)\;d\beta`} />
      <p><M>D</M> is the distance from source to center, <M>t</M> is how far the point lies beyond the center, <M>s</M> is where its ray meets the detector, <M>{String.raw`p'_\beta`}</M> is the weighted measurement at angle <M>{String.raw`\beta`}</M> and <M>h</M> is the filter.</p>
      <h2 id="iterative">Iterative method</h2>
      <p>Start with an empty image. Simulate what the scanner would have measured, compare with what it did measure, and spread the difference back over the image. Repeat. A smoothing step prefers flat areas with sharp edges. This takes longer, but needs far fewer angles.</p>
      <Eq label="Iterative update" tex={String.raw`x \leftarrow x+\lambda\,\frac{A^{T}\big[(p-Ax)/A1\big]}{A^{T}1}`} />
      <p><M>A</M> turns an image <M>x</M> into measurements, and <M>p</M> holds the real ones.</p>
      <h2 id="faults">What goes wrong</h2>
      <Table text={2} head={['What you see', 'Why', 'Try it']} rows={[
        ['Grain', 'Too few photons', 'Low dose'],
        ['Fine streaks from edges', 'Too few angles', 'Too few angles'],
        ['Dark middle', 'Soft X-rays are absorbed first, so the beam hardens', 'Turn off beam hardening correction'],
        ['Dark bands near metal', 'Almost nothing gets through', 'Metal hip'],
      ]} />
      <h2 id="check">Accuracy</h2>
      <Table head={['Check', 'Result']} rows={[
        ['Water, should be 0 HU', `${results.water.meanHu} HU`],
        ['Air, should be −1000 HU', `${results.water.airMeanHu} HU`],
        ['Average difference from scikit-image', `${reference.meanDifferenceHu} HU`],
        ['Dark middle without correction', `${results.cupping.uncorrectedHu} HU`],
        ['Dark middle with correction', `${results.cupping.correctedHu} HU`],
      ]} />
      <h2 id="limits">Limits</h2>
      <ul>
        <li>It scans one flat slice at a time. Real scanners move the patient and record many slices at once.</li>
        <li>X-rays that scatter inside the body and still hit the detector are left out.</li>
        <li>The patient holds perfectly still.</li>
        <li>The link between mAs and photon count is a realistic choice, not a measurement of a real scanner.</li>
      </ul>
    </MethodsPage>
  );
}
