# Radiation Sim

A virtual CT scanner and a radiation therapy simulator that share one digital body, running live in your browser.

Hospitals use radiation twice: first to **find** a tumor, then to **destroy** it. This project simulates both.

![The treatment planner with a lung tumor](docs/images/therapy.png)

> This is an educational project about an invented body. It is not a medical tool.

This README is the main reference for the project. It covers what exists, what does not, and how far to trust it. The [docs](docs/README.md) go deeper on each part.

## Contents

1. [What it does](#what-it-does)
2. [Scope](#scope)
3. [Scale](#scale)
4. [Run it](#run-it)
5. [The body](#the-body)
6. [CT scanner](#ct-scanner)
7. [Radiation therapy](#radiation-therapy)
8. [Can the results be trusted?](#can-the-results-be-trusted)
9. [How the code is organized](#how-the-code-is-organized)
10. [Commands](#commands)
11. [Deploy](#deploy)

## What it does

| Tab | The question it answers | Subjects |
|---|---|---|
| **Body** | What is inside, and what is it made of? | Anatomy, tissue physics |
| **CT scanner** | How do you see inside someone without opening them? | Image reconstruction, X-ray physics |
| **Radiation therapy** | How do you hit a tumor and spare everything around it? | Dose calculation, particle physics |

Nothing on screen is a recording. Every image, curve and number is calculated in your browser while you watch.

## Scope

| Included | Work in progress | Not planned |
|---|---|---|
| A 3D body from head to pelvis | Arms and legs, shown in grey | Real patient scans |
| CT of any single slice, with two reconstruction methods | | Scanning the whole body in one run |
| Photon and proton treatment, up to six beams | | Beams that change shape or strength as they turn |
| A fast dose engine, and Monte Carlo to check it | | Predicting cure or side effects |
| Lung, brain and prostate cases, and a water tank | | Any clinical use |

The arms and legs are outlines only. They contain no bone or tissue, and neither simulator can see them.

## Scale

| | |
|---|---|
| Body | 22 labelled parts, built from about 400 shapes and 13 materials |
| One CT scan | 720 angles × 640 detectors = 460,800 measurements, in a few seconds |
| One treatment plan | Up to half a million 4 mm cubes of tissue, in about a second |
| One Monte Carlo check | Millions of particles followed one by one, usually within a minute |

It is a static website. There is no server, account or database.

## Run it

You need [Node.js](https://nodejs.org) 22.18 or later.

```bash
npm ci
```

```bash
npm run dev
```

Open the address it prints.

## The body

![The 3D body, with arms and legs in grey](docs/images/body.png)

Each bone and organ is a smooth shape with a real density and chemical makeup. Both simulators read this same body, so what you see in the scanner is what you treat.

**Try this first:** hide the body and the ribs, then click the organs behind them.

Full explanation: [docs/body.md](docs/body.md)

## CT scanner

![A CT scan of the chest](docs/images/ct.png)

X-rays pass through one slice of the body from hundreds of angles. The scanner only learns how much came out the other side. From that alone, it calculates a picture of the inside.

**What you can do**

- Scan at any height from the pelvis to the top of the head.
- Change the voltage, the exposure and the number of angles, and see what each costs in quality.
- Reconstruct with a direct formula or by repeated correction.
- Compare the scan with the true body, point by point.

**Try this first:** pick *Too few angles*, then *Few angles, iterative*. Both use the same 60 pictures.

Full explanation: [docs/ct.md](docs/ct.md)

## Radiation therapy

You aim beams at a tumor and see the dose everywhere else.

- **Photons** (X-rays) pass right through, so several beams have to cross at the tumor.
- **Protons** stop at a depth you choose, so little dose goes beyond it.

![Photon beams crossing at a tumor in 3D](docs/images/therapy-3d.png)

**What you can do**

- Drag beams around the patient and watch the dose update.
- Switch between photons and protons, and compare the dose to each organ.
- Check the fast result with Monte Carlo, which follows millions of particles.

**Try this first:** open *Prostate*, note the dose to the rectum, then switch to *Protons*.

Full explanation: [docs/therapy.md](docs/therapy.md)

## Can the results be trusted?

Each part is compared with something it did not produce: an exact formula, published tables, separate software, or a slower and more faithful method.

| Part | Compared with | Result |
| --- | --- | --- |
| X-ray measurement | Exact formula for a water disc | Same to 1 × 10⁻⁷ |
| CT image | A second reconstruction by scikit-image in Python | Average difference 0.07 HU, spread 3.25 HU |
| CT image | Water, which must read 0 HU | 0.0839 HU |
| Proton range | NIST PSTAR tables, 70 to 230 MeV | Within 0.15% |
| Photon dose with depth | This project's Monte Carlo | Within 1.8 percentage points down to 25 cm |
| Fast dose in patients | This project's Monte Carlo | 93.1% to 99% of points agree |

Points agree when the two engines are within 3% of the prescribed dose or 3 mm. The weakest case is protons in lung, where the fast engine is known to struggle.

This shows that the equations are solved correctly. It does not show that they describe a real patient. All the numbers: [docs/accuracy.md](docs/accuracy.md)

## How the code is organized

`body` is shared. `ct` and `therapy` depend on it, but never on each other. Inside each, `model/` holds the physics and contains no browser code.

```text
src/
  app/          header, home page, routing
  shared/       charts, controls, slices, colors
  body/         model/ rendering/ worker/
  ct/           model/ worker/ views/
  therapy/      model/ rendering/ worker/ views/
tests/          physics tests for each part, and e2e/ for the app in a real browser
scripts/        data tables, accuracy studies, reports, screenshots
results/        measured numbers behind the accuracy page
docs/           explanations
```

More detail: [docs/architecture.md](docs/architecture.md)

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app for development |
| `npm run build` | Type-check, then build the site into `dist/` |
| `npm run preview` | Serve the built site |
| `npm test` | Run the physics tests |
| `npm run test:e2e` | Run the browser tests (once first: `npx playwright install chromium`) |
| `npm run validate:ct` | Repeat the CT accuracy study |
| `npm run validate:therapy` | Repeat the dose accuracy study, several minutes on all cores |
| `npm run reference:ct` | Reconstruct a slice with scikit-image and compare |
| `npm run report` | Rewrite the accuracy page and the table above from `results/` |
| `npm run data:materials` | Rebuild tissue data from NIST tables |
| `npm run data:kernel` | Rebuild the photon scatter data with Monte Carlo |
| `npm run screenshots` | Retake the pictures (needs `npm run preview` running) |

`reference:ct` and `data:materials` need Python: `pip install -r scripts/requirements.txt`

## Deploy

The build is a folder of static files, so any static host works. `wrangler.jsonc` holds the settings for Cloudflare Workers:

| Setting | Value |
|---|---|
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
