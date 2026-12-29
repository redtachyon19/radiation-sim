# Radiation therapy

[README](../README.md) / Radiation therapy

![Three beams crossing at a lung tumor](images/plan.png)

## The problem

Enough radiation kills any tumor. The hard part is everything around it. A plan is a choice of beams that puts a high dose in the target and as little as possible elsewhere.

Dose is measured in **gray (Gy)**: one joule of energy absorbed per kilogram.

## Photons and protons

| | Photons | Protons |
|---|---|---|
| What they are | High-energy X-rays (6 MV) | Hydrogen nuclei, up to about 230 MeV |
| Where the dose goes | Highest just under the skin, then fades slowly | Low at first, highest just before they stop |
| Beyond the target | A lot still comes out the other side | Almost nothing |
| Weak point | Healthy tissue behind the tumor | Knowing exactly where they stop |

The chart *Dose along beam 1* shows this difference directly.

## The fast engine

It updates while you drag a beam.

**Photons** use the collapsed cone method:

1. Find how much energy the beam releases at each point.
2. Spread it along 68 directions, further in light tissue and less far in dense tissue.

The spreading rule is fitted to this project's own Monte Carlo (`npm run data:kernel`).

**Protons** use pencil beams:

1. Cover the target with a grid of thin beams 5 mm apart.
2. Give each beam a stack of energies, so that it stops across the whole depth of the target.
3. Widen each beam as protons scatter on the way in.

## Monte Carlo

The fast engine simplifies. Monte Carlo does not take the same shortcuts: it follows particles one at a time and picks each event at random with the right probability.

| Particle | Events simulated |
|---|---|
| Photon | Compton scattering, photoelectric absorption, pair production |
| Electron | Slowing down, many small changes of direction |
| Proton | Slowing down with random variation, small changes of direction, nuclear collisions |

Early results are noisy. It stops when the typical noise falls below 3%, then reports how well the fast engine agrees.

## Goals

Each patient has a list of goals. A plan is judged against them after every change.

| Goal | Limit | Applies to | Source |
|---|---|---|---|
| Target covered | 95% of it gets at least 90% of the prescription | All | This project |
| No hot spot in healthy tissue | Below 107% of the prescription | All | This project, using the usual upper limit for a target |
| Lungs | Less than 30% gets 20 Gy | Lung, breast | QUANTEC |
| Heart | Less than 10% gets 25 Gy | Lung, breast | QUANTEC |
| Spinal cord | Highest dose below 50 Gy | Lung | QUANTEC |
| Esophagus | Average below 34 Gy | Lung | QUANTEC |
| Brainstem | Highest dose below 54 Gy | Brain | QUANTEC |
| Eyes | Highest dose below 45 Gy | Brain | Emami, for the retina |
| Rectum | Less than 50% gets 50 Gy | Prostate, cervix | QUANTEC |
| Bladder | Less than 50% gets 65 Gy | Prostate | RTOG 0415 |
| Bladder | Less than 35% gets 45 Gy | Cervix | RTOG 0418, a trial for a nearby cancer |
| Thigh bones | Highest dose below 52 Gy | Prostate | Emami |

The organ limits were taken from published summary tables, not from the original papers. They are simplified:

- *Highest dose* means the hottest 2% of the organ. Clinics use smaller volumes.
- Percentages count only the part of an organ inside the calculated region, not always the whole organ.
- Clinics usually ask for better target coverage, 95% of the prescription. Here every plan is scaled to the target's average dose, which makes that hard to reach, so the project uses 90%.

The first plan always fails at least one goal, and at least one plan meets them all with each kind of radiation. A test checks both for every patient.

## Reading the numbers

- **Average** dose to the target always equals the prescription with the fast engine, because the plan is scaled to it.
- **How much of each organ gets a dose** is known as a dose-volume histogram. The target's line should stay at 100% and drop sharply at the prescription. Other lines should fall early.

## Cases

Lung and brain are available for both bodies. Prostate is for the man, breast and cervix for the woman.

| Case | Prescription | What makes it hard |
|---|---|---|
| Lung | 60 Gy | The lung hardly slows the beam, so range is difficult to predict |
| Brain | 54 Gy | The eyes and brainstem are close |
| Prostate | 78 Gy | The rectum touches the target, and the testes are close below it |
| Breast | 50 Gy | The lung and heart lie just behind the ribs, so the beams have to skim past |
| Cervix | 50 Gy | The bladder is in front and the rectum behind |
| Water tank | 2 Gy | Nothing. It shows a beam in its simplest form |

![Beams crossing at the tumor in 3D](images/plan-3d.png)

Prescriptions are typical textbook values. They are there to give the numbers a sense of size.

## What it leaves out

- Beams lie in one plane and have equal strength across their width.
- Stray electrons from the treatment machine are ignored, so skin dose reads low.
- Nuclear collisions of protons use a simple rule: 60% of the energy stays, the rest leaves.
- Breathing, daily positioning errors and repeated sessions are not modelled.
- It shows dose only. It does not predict cure or side effects.

How well it works: [Accuracy](accuracy.md#radiation-therapy)
