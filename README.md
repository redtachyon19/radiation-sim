# Radiation Sim

A virtual CT scanner and a radiation therapy simulator that share the same digital bodies, a woman and a male pelvis, running live in your browser.

Hospitals use radiation twice: first to **find** a tumor, then to **destroy** it. This project simulates both.

![The treatment planner with a lung tumor](docs/images/therapy.png)

> This is an educational project about digital bodies. It is not a medical tool.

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
12. [Credits and license](#credits-and-license)

## What it does

| Part | The question it answers | Subjects |
|---|---|---|
| **CT scanner** | How do you see inside someone without opening them? | Image reconstruction, X-ray physics |
| **Radiation therapy** | How do you hit a tumor and spare everything around it? | Dose calculation, particle physics |
| **Anatomy**, opened with *Explore anatomy* on the home screen | What is inside, and what is it made of? | Anatomy, tissue physics |

Nothing on screen is a recording. Every image, curve and number is calculated in your browser while you watch.

## Scope

| Included | Not planned |
|---|---|
| A complete woman and a male pelvis: skin, fat, muscles, skeleton, organs, vessels | Real patient scans |
| CT of any single slice, with two reconstruction methods | Scanning the whole body in one run |
| Photon and proton treatment, up to six beams | Beams that change shape or strength as they turn |
| A fast dose engine, and Monte Carlo to check it | Predicting whether one person is cured or harmed |
| Lung, brain, breast and cervix cases for the woman, prostate for the male pelvis, and a water tank | Any clinical use |

Use the **Female / Male pelvis** switch under the body to change patient.

The arms are part of the body, but they are left out of treatments, and of scans unless you turn on *Arms in the scan*. In a hospital the patient raises them out of the way.

## Scale

| | |
|---|---|
| Two bodies | More than 900 separate parts each, 39 labelled organs and tissues between them, 14 materials |
| Tissue grid | About 150 million cells of 1 × 1 × 2 mm per body, packed into 2 MB |
| 3D surfaces | About 900,000 triangles per body |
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

The bodies combine several models. The inside comes from [BodyParts3D](https://github.com/Kevin-Mattheus-Moerman/BodyParts3D), with about 900 named bones, muscles, organs and vessels. The woman's visible skin, face and hair come from the [Panam Palmer model](https://smutba.se/project/f9de7df4-33d3-4b2f-8e6b-3dc7c18d71dc/) by [Kenjjoo (@KenjjooNSFW)](https://x.com/KenjjooNSFW), and the skin of the male pelvis from the [Jason Duval model](https://smutba.se/project/ee2ae1e2-f509-49a4-ab65-0759c9cae9ad/) by [@Ryst_XXX](https://x.com/Ryst_XXX), and everything inside is shaped to fit them, using [MakeHuman](https://github.com/makehumancommunity/makehuman) as a go-between. This project turns both into solid tissue with real densities and chemical makeup. It also adds what the sources lack, such as fat, marrow, blood and spinal fluid. Both simulators read this same body, so what you see in the scanner is what you treat.

The woman is the main body. She has her own skin, face and proportions, and every inner part is reshaped to fit them. The male pelvis is there for the organs she does not have. It runs from just under the ribs to the upper thighs. Her uterus, cervix, ovaries, fallopian tubes and milk glands come from the [Human Reference Atlas](https://humanatlas.io).

![The digital woman without her skin: skeleton, organs and vessels](docs/images/body-female.png)

| The woman | |
|---|---|
| Height | 178 cm (5 ft 10) |
| Weight | 60 kg |
| Muscle | 20 kg |
| Fat | 36% |

![The muscles](docs/images/muscles.png)

**Try this first:** switch to *Muscles* and click a few to see their names.

Full explanation: [docs/body.md](docs/body.md)

## CT scanner

![A CT scan of the chest](docs/images/ct.png)

X-rays pass through one slice of the body from hundreds of angles. The scanner only learns how much came out the other side. From that alone, it calculates a picture of the inside.

**What you can do**

- Scan at any height from the feet to the top of the head.
- Change the voltage, the radiation dose and the number of angles, and see what each costs in quality.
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
- Raise or lower the total dose, and see when the tumor is missed or an organ goes over its safe limit.
- Switch between photons and protons, and compare the dose to each organ.
- Check the fast result with Monte Carlo, which follows millions of particles.

**Try this first:** open *Prostate*, note the dose to the rectum, then switch to *Protons*. For the woman, open *Breast* and see how the beams skim past the heart.

Full explanation: [docs/therapy.md](docs/therapy.md)

## Can the results be trusted?

Each part is compared with something it did not produce: an exact formula, published tables, separate software, or a slower and more faithful method.

| Part | Compared with | Result |
| --- | --- | --- |
| X-ray measurement | Exact formula for a water disc | Same to 1 × 10⁻⁷ |
| CT image | A second reconstruction by scikit-image in Python | Average difference 0.01 HU, spread 5.18 HU |
| CT image | Water, which must read 0 HU | 0.0841 HU |
| Proton range | NIST PSTAR tables, 70 to 230 MeV | Within 0.15% |
| Photon dose with depth | This project's Monte Carlo | Within 1.8 percentage points down to 25 cm |
| Fast dose in patients | This project's Monte Carlo | 93.1% to 99.7% of points agree |

Points agree when the two engines are within 3% of the prescribed dose or 3 mm. The weakest case is protons in lung, where the fast engine is known to struggle.

This shows that the equations are solved correctly. It does not show that they describe a real patient. All the numbers: [docs/accuracy.md](docs/accuracy.md)

## How the code is organized

`body` is shared. `ct` and `therapy` depend on it, but never on each other. Inside each, `model/` holds the physics and contains no browser code.

```text
src/
  app/          header, routing
  shared/       charts, controls, slices, colors
  body/         model/ rendering/ data/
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
| `npm run data:body` | Rebuild both bodies from their sources (see [docs/body.md](docs/body.md#rebuild-them)) |
| `npm run data:materials` | Rebuild tissue data from NIST tables |
| `npm run data:kernel` | Rebuild the photon scatter data with Monte Carlo |
| `npm run screenshots` | Retake the pictures (needs `npm run preview` running) |

`reference:ct`, `data:body` and `data:materials` need Python: `pip install -r scripts/requirements.txt`

## Deploy

The build is a folder of static files, so any static host works. `wrangler.jsonc` holds the settings for Cloudflare Workers:

| Setting | Value |
|---|---|
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |

## Credits and license

The site's footer links here. Where every part was downloaded from, with its license, is in [docs/body.md](docs/body.md#where-the-shapes-come-from).

The inside of both bodies is adapted from BodyParts3D:

> BodyParts3D, (c) The Database Center for Life Science licensed under CC Attribution-Share Alike 2.1 Japan

The files in `src/body/data/` are therefore shared under the same [CC BY-SA 2.1 JP](https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en) license. The woman's reproductive organs and milk glands are adapted from the [HuBMAP Human Reference Atlas](https://humanatlas.io) 3D reference organs, used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The woman's visible skin, eyes and hair are adapted from the [Panam Palmer model](https://smutba.se/project/f9de7df4-33d3-4b2f-8e6b-3dc7c18d71dc/) by [Kenjjoo (@KenjjooNSFW)](https://x.com/KenjjooNSFW), used with the artist's permission. The skin of the male pelvis is adapted from the [Jason Duval model](https://smutba.se/project/ee2ae1e2-f509-49a4-ab65-0759c9cae9ad/) by [@Ryst_XXX](https://x.com/Ryst_XXX), who asks to be tagged in anything made with it. No formal license is recorded for it. Neither is covered by the license above.

The outlines of the tissue grids are made with the [MakeHuman](https://github.com/makehumancommunity/makehuman) base mesh, shape targets and masks, which its authors released into the public domain under [CC0](https://creativecommons.org/publicdomain/zero/1.0/).

The surface pictures of the organs, bones and other tissues in the 3D view were generated with ChatGPT. They are for looks only, and neither simulator uses them.

What was changed is listed in [docs/body.md](docs/body.md#what-was-changed).
