# Accuracy

[README](../README.md) / Accuracy

Every number on this page is written by `npm run report` from the files in `results/`. None is typed by hand.

A match here means the equations are solved correctly. It does not mean the result is right for a real patient.

## CT scanner

### Measuring

A disc of water has a known answer for every ray. The largest error over 90 angles and 640 detectors is 1.2e-7.

### Reconstructing

| Check | Result |
| --- | --- |
| Water disc, 30 cm wide (should be 0 HU) | 0.0839 HU |
| Air around it (should be −1000 HU) | -999.98 HU |
| Chest slice against scikit-image, average difference | -0.07 HU |
| Chest slice against scikit-image, spread | 3.25 HU |

The scikit-image comparison takes the same measurements, rearranges them into parallel rays in Python and reconstructs them with separate code.

### Beam hardening

Soft X-rays are absorbed first, so the middle of an object looks too dark. In a water disc the edge reads 30.2 HU higher than the center without correction, and 0.21 HU with it.

The correction assumes everything is water, so bone still causes trouble. A chest scan without noise is off by 14.7 HU in soft tissue, mostly in dark bands between the bones of the spine. With an imaginary beam of a single energy, which cannot harden, that drops to 4.71 HU. Real scanners show the same bands.

### Noise

Four times the exposure should halve the noise.

| Exposure, mAs | Noise, HU |
| --- | --- |
| 50 | 7.94 |
| 200 | 3.92 |
| 800 | 1.96 |

### Few angles

The iterative method gets closer to the measurements every round. On noise-free data its remaining error falls from 1.84 to 0.0611 in ten rounds. With only 60 angles through the chest:

| Method | Soft tissue error, HU |
| --- | --- |
| Direct | 173 |
| Iterative | 48.6 |

## Radiation therapy

### Protons in water

| Energy, MeV | Range here, cm | Range from NIST, cm |
| --- | --- | --- |
| 70 | 4.076 | 4.082 |
| 100 | 7.713 | 7.718 |
| 150 | 15.77 | 15.78 |
| 200 | 25.95 | 25.96 |
| 230 | 32.94 | 32.96 |

From 5 to 250 MeV the stopping power is within 1.3% of NIST.

### Photons in water

Dose along the middle of a 10 × 10 cm beam, as a percentage of the highest Monte Carlo dose:

| Depth, cm | Fast engine | Monte Carlo |
| --- | --- | --- |
| 1.5 | 102 | 101 |
| 5 | 88.6 | 86.8 |
| 10 | 67.2 | 65.4 |
| 15 | 50.3 | 50.6 |
| 20 | 37.5 | 36.5 |
| 25 | 27.9 | 28 |

### Fast engine against Monte Carlo

Both engines calculate absolute dose, so nothing is scaled to make them match.

- **Points that agree** counts points within 3% of the prescription or 3 mm. Monte Carlo noise lowers it.
- **Engine difference** is the typical gap where the dose is high, with the noise taken out.

| Case | Radiation | Points that agree | Engine difference | Monte Carlo noise |
| --- | --- | --- | --- | --- |
| Lung | Photons | 95.7% | 4.07% | 2.32% |
| Lung | Protons | 93.1% | 12% | 1.38% |
| Brain | Photons | 99% | 1.26% | 1.88% |
| Brain | Protons | 98.8% | 3.54% | 1.04% |
| Prostate | Photons | 94% | 0.843% | 2.27% |
| Prostate | Protons | 97.2% | 3.55% | 1.37% |
| Water tank | Photons | 79.7% | 1.79% | 3.94% |
| Water tank | Protons | 93.2% | 0.752% | 2.21% |

The largest gap is protons in lung, at 12%. A proton that clips a rib or blood vessel stops earlier than its neighbor, and the fast engine cannot follow each path. Monte Carlo can, which is why the app offers it.

## Repeat the checks

```bash
pip install -r scripts/requirements.txt
npm run reference:ct
npm run validate:ct
npm run validate:therapy
npm run report
```
