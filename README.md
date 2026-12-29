# Radiation Sim

Find a tumor on a CT scan, then destroy it with radiation, without harming the patient. A simulation that runs live in your browser.

Hospitals use radiation twice: first to **find** a tumor, then to **destroy** it. This project simulates both on the same digital bodies, a man and a woman.

![Aiming three beams at a lung tumor, with every goal met](docs/images/plan.png)

> This is an educational project about digital bodies. It is not a medical tool.

This README is the main reference for the project. It covers what exists, what does not, and how far to trust it. The [docs](docs/README.md) go deeper on each part.

## Contents

1. [What it does](#what-it-does)
2. [Scope](#scope)
3. [Scale](#scale)
4. [Run it](#run-it)
5. [One patient, four steps](#one-patient-four-steps)
6. [Experiments](#experiments)
7. [The bodies](#the-bodies)
8. [Can the results be trusted?](#can-the-results-be-trusted)
9. [How the code is organized](#how-the-code-is-organized)
10. [Commands](#commands)
11. [Deploy](#deploy)
12. [Credits and license](#credits-and-license)

## What it does

You choose a patient with a tumor and take them through treatment.

| Patient | What makes it hard |
|---|---|
| Lung tumor | Air barely slows a beam, so healthy lung is easy to hit |
| Brain tumor | Every beam has to cross healthy brain |
| Prostate cancer | Bladder on one side, rectum on the other, hips in the way |
| Breast tumor | The heart and a lung lie right behind it |
| Cervical cancer | No direction gives a short way in |

Nothing on screen is a recording. Every image, curve and number is calculated in your browser while you watch.

## Scope

| Included | Not planned |
|---|---|
| A complete man and woman: skin, fat, muscles, skeleton, organs, vessels | Real patient scans |
| CT of any single slice, with two reconstruction methods | Scanning the whole body in one run |
| Photon and proton treatment, up to six beams | Beams that change shape or strength as they turn |
| A fast dose engine, and Monte Carlo to check it | Predicting cure or side effects |
| Five patients, a water tank and four experiments | Any clinical use |

The lung and brain tumors can be seen in either body. The link is next to the patient's name.

The arms are part of the body, but they are left out of scans and treatments. In a hospital the patient raises them out of the way.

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

## One patient, four steps

### 1. The problem

![The lungs, heart and spinal cord around a lung tumor](docs/images/problem.png)

The tumor inside the body, and the organs that could be hurt on the way to it. Turn the body, click any part, or switch to the skeleton, muscles or skin.

### 2. Find it

![The tumor outlined on a CT scan](docs/images/scan.png)

X-rays pass through one slice of the body from hundreds of angles. From how much comes out the other side, the picture is calculated in front of you. Click where you think the tumor is, then see how low the X-ray dose can go before it disappears.

How it works: [docs/ct.md](docs/ct.md)

### 3. Aim

![A single beam gives healthy tissue far too much dose](docs/images/plan-first.png)

You start with one beam, and it fails. Move it, add more, or switch between two kinds of radiation:

- **Photons** (X-rays) pass right through, so several beams have to cross at the tumor.
- **Protons** stop at a depth you choose, so little dose goes beyond it.

A list of goals shows what is still wrong. Most organ limits come from published medical guidelines. Every patient can be solved, with either kind.

### 4. Check

![The brain plan checked particle by particle](docs/images/check.png)

The dose so far came from a fast method. This step follows millions of single particles through the body and judges the goals again.

How it works: [docs/therapy.md](docs/therapy.md)

## Experiments

![A scan from too few angles](docs/images/experiment-scan.png)

Four places to push one idea until it breaks: a scan from too few angles, a scan with very little radiation, a metal hip, and beams fired into plain water. The scanner settings are all open here.

## The bodies

![The digital man without his skin: skeleton, organs and vessels](docs/images/body.png)

The bodies combine two open models. The inside comes from [BodyParts3D](https://github.com/Kevin-Mattheus-Moerman/BodyParts3D), with about 900 named bones, muscles, organs and vessels. The man is that model, colored and enlarged to 5 ft 8. The woman's outside, meaning her skin, face, hands and feet, comes from [MakeHuman](https://github.com/makehumancommunity/makehuman). This project turns both into solid tissue with real densities and chemical makeup. It also adds what the sources lack, such as fat, marrow, blood and spinal fluid. Both simulators read this same body, so what you see in the scanner is what you treat.

The woman is not the man with a few organs swapped. She has her own skin, face and proportions, and every inner part is reshaped to fit them, with less muscle and more fat. Her uterus, cervix, ovaries, fallopian tubes and milk glands come from the [Human Reference Atlas](https://humanatlas.io).

![The digital woman without her skin: skeleton, organs and vessels](docs/images/body-female.png)

| | Man | Woman |
|---|---|---|
| Height | 173 cm (5 ft 8) | 160 cm (5 ft 3) |
| Weight | 76 kg | 55 kg |
| Muscle | 28 kg | 19 kg |
| Fat | 34% | 36% |

![The muscles](docs/images/muscles.png)

Full explanation: [docs/body.md](docs/body.md)

## Can the results be trusted?

Each part is compared with something it did not produce: an exact formula, published tables, separate software, or a slower and more faithful method.

| Part | Compared with | Result |
| --- | --- | --- |
| X-ray measurement | Exact formula for a water disc | Same to 1 × 10⁻⁷ |
| CT image | A second reconstruction by scikit-image in Python | Average difference 0.01 HU, spread 5.18 HU |
| CT image | Water, which must read 0 HU | 0.0841 HU |
| Proton range | NIST PSTAR tables, 70 to 230 MeV | Within 0.15% |
| Photon dose with depth | This project's Monte Carlo | Within 1.8 percentage points down to 25 cm |
| Fast dose in patients | This project's Monte Carlo | 94.4% to 99.5% of points agree |

Points agree when the two engines are within 3% of the prescribed dose or 3 mm. The weakest case is protons in lung, where the fast engine is known to struggle.

This shows that the equations are solved correctly. It does not show that they describe a real patient. All the numbers: [docs/accuracy.md](docs/accuracy.md)

## How the code is organized

`body` is shared. `ct` and `therapy` depend on it, but never on each other. `patient` joins them into the four steps. Inside each, `model/` holds the physics and contains no browser code.

```text
src/
  app/          header, home page, routing
  patient/      the five patients and the four steps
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

The credits live here and not on the website, which links to this repository.

The man, and the inside of the woman, are adapted from BodyParts3D:

> BodyParts3D, (c) The Database Center for Life Science licensed under CC Attribution-Share Alike 2.1 Japan

The files in `src/body/data/` are therefore shared under the same [CC BY-SA 2.1 JP](https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en) license. The woman's reproductive organs and milk glands are adapted from the [HuBMAP Human Reference Atlas](https://humanatlas.io) 3D reference organs, used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The woman's skin is made with the [MakeHuman](https://github.com/makehumancommunity/makehuman) base mesh, shape targets and masks, which its authors released into the public domain under [CC0](https://creativecommons.org/publicdomain/zero/1.0/).

What was changed is listed in [docs/body.md](docs/body.md#what-was-changed).
