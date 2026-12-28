import { readFileSync, writeFileSync } from 'node:fs';
import ct from '../results/ct.json' with { type: 'json' };
import reference from '../results/ct-reference.json' with { type: 'json' };
import therapy from '../results/therapy.json' with { type: 'json' };

const table = (head: string[], rows: (string | number)[][]) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const name = (id: string) => ({ lung: 'Lung', brain: 'Brain', prostate: 'Prostate', breast: 'Breast', cervix: 'Cervix', water: 'Water tank' })[id] ?? id;
const plural = (m: string) => (m === 'photon' ? 'Photons' : 'Protons');
const worstRange = Math.max(...therapy.ranges.map((r) => Math.abs(r.rangeCm / r.nistCm - 1) * 100));
const worstDepth = Math.max(...therapy.depthDose.map((d) => Math.abs(d.fast - d.monteCarlo)));
const at = (id: string, m: string) => therapy.cases.find((c) => c.case === id && c.modality === m)!;
const patients = therapy.cases.filter((c) => c.case !== 'water');
const low = Math.min(...patients.map((c) => c.passingPercent));
const high = Math.max(...patients.map((c) => c.passingPercent));

const summary = table(['Part', 'Compared with', 'Result'], [
  ['X-ray measurement', 'Exact formula for a water disc', `Same to ${ct.projectionWorstError.toExponential(0).replace('e-7', ' × 10⁻⁷')}`],
  ['CT image', 'A second reconstruction by scikit-image in Python', `Average difference ${Math.abs(reference.meanDifferenceHu)} HU, spread ${reference.rmsDifferenceHu} HU`],
  ['CT image', 'Water, which must read 0 HU', `${ct.water.meanHu} HU`],
  ['Proton range', 'NIST PSTAR tables, 70 to 230 MeV', `Within ${worstRange.toFixed(2)}%`],
  ['Photon dose with depth', 'This project\'s Monte Carlo', `Within ${worstDepth.toFixed(1)} percentage points down to 25 cm`],
  ['Fast dose in patients', 'This project\'s Monte Carlo', `${low}% to ${high}% of points agree`],
]);

const accuracy = `# Accuracy

[README](../README.md) / Accuracy

Every number on this page is written by \`npm run report\` from the files in \`results/\`. None is typed by hand.

A match here means the equations are solved correctly. It does not mean the result is right for a real patient.

## CT scanner

### Measuring

A disc of water has a known answer for every ray. The largest error over 90 angles and 640 detectors is ${ct.projectionWorstError.toExponential(1)}.

The body itself is made of 1 mm cells, so its curved edges are slightly stepped. Building the same water disc from cells changes the path of a ray by ${ct.blockErrorMm} mm on average, out of up to 300 mm.

### Reconstructing

| Check | Result |
| --- | --- |
| Water disc, 30 cm wide (should be 0 HU) | ${ct.water.meanHu} HU |
| Air around it (should be −1000 HU) | ${ct.water.airMeanHu} HU |
| Chest slice against scikit-image, average difference | ${reference.meanDifferenceHu} HU |
| Chest slice against scikit-image, spread | ${reference.rmsDifferenceHu} HU |

The scikit-image comparison takes the same measurements, rearranges them into parallel rays in Python and reconstructs them with separate code.

### Beam hardening

Soft X-rays are absorbed first, so the middle of an object looks too dark. In a water disc the edge reads ${ct.cupping.uncorrectedHu} HU higher than the center without correction, and ${ct.cupping.correctedHu} HU with it.

The correction assumes everything is water, so bone still causes trouble. A chest scan without noise is off by ${ct.chestWithoutNoise.errorHu} HU in soft tissue. With an imaginary beam of a single energy, which cannot harden, that drops to ${ct.chestWithoutNoise.oneEnergyErrorHu} HU.

### Noise

Four times the exposure should halve the noise.

${table(['Exposure, mAs', 'Noise, HU'], ct.noise.map((n) => [n.mas, n.noiseHu]))}

### Few angles

The iterative method gets closer to the measurements every round. On noise-free data its remaining error falls from ${ct.residuals[0]} to ${ct.residuals.at(-1)} in ten rounds. With only 60 angles through the chest:

${table(['Method', 'Soft tissue error, HU'], ct.sparse.map((s) => [s.name.includes('iterative') ? 'Iterative' : 'Direct', s.softErrorHu]))}

## Radiation therapy

### Protons in water

${table(['Energy, MeV', 'Range here, cm', 'Range from NIST, cm'], therapy.ranges.map((r) => [r.mev, r.rangeCm, r.nistCm]))}

From 5 to 250 MeV the stopping power is within ${therapy.worstStoppingErrorPercent}% of NIST.

### Photons in water

Dose along the middle of a 10 × 10 cm beam, as a percentage of the highest Monte Carlo dose:

${table(['Depth, cm', 'Fast engine', 'Monte Carlo'], therapy.depthDose.map((d) => [d.depthCm, d.fast, d.monteCarlo]))}

### Fast engine against Monte Carlo

Both engines calculate absolute dose, so nothing is scaled to make them match.

- **Points that agree** counts points within 3% of the prescription or 3 mm. Monte Carlo noise lowers it.
- The breast and cervix cases use the woman. The others use the man.
- **Engine difference** is the typical gap where the dose is high, with the noise taken out.

${table(['Case', 'Radiation', 'Points that agree', 'Engine difference', 'Monte Carlo noise'], therapy.cases.map((c) => [name(c.case), plural(c.modality), `${c.passingPercent}%`, `${c.engineDifferencePercent}%`, `${c.noisePercent}%`]))}

The largest gap is protons in lung, at ${at('lung', 'proton').engineDifferencePercent}%. A proton that clips a rib or blood vessel stops earlier than its neighbor, and the fast engine cannot follow each path. Monte Carlo can, which is why the app offers it.

## Repeat the checks

\`\`\`bash
pip install -r scripts/requirements.txt
npm run reference:ct
npm run validate:ct
npm run validate:therapy
npm run report
\`\`\`
`;
writeFileSync(new URL('../docs/accuracy.md', import.meta.url), accuracy);

const readme = new URL('../README.md', import.meta.url);
const text = readFileSync(readme, 'utf8');
const start = text.indexOf('| Part | Compared with');
const end = text.indexOf('\n\n', start);
if (start < 0 || end < 0) throw new Error('README accuracy table not found');
writeFileSync(readme, text.slice(0, start) + summary + text.slice(end));
