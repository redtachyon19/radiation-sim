# Radiation therapy

[README](../README.md) / Radiation therapy

![The treatment planner](images/therapy.png)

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

## Reading a plan

- **Target average** always equals the prescription with the fast engine, because the plan is scaled to it.
- **95% of target gets** should be close to the prescription. If it is much lower, part of the tumor is missed.
- **Outside target** adds up all dose to healthy tissue.
- **How much of each organ gets a dose** is known as a dose-volume histogram. The target's line should stay at 100% and drop sharply at the prescription. Other lines should fall early.

## Cases

The woman has the lung, brain, breast and cervix cases. The male pelvis has the prostate case. The water tank is available with both.

| Case | Prescription | What makes it hard |
|---|---|---|
| Lung | 60 Gy | The lung hardly slows the beam, so range is difficult to predict |
| Brain | 54 Gy | The eyes and brainstem are close |
| Prostate | 78 Gy | The rectum touches the target, and the testes are close below it |
| Breast | 50 Gy | The lung and heart lie just behind the ribs, so the beams have to skim past |
| Cervix | 50 Gy | The bladder is in front and the rectum behind |
| Water tank | 2 Gy | Nothing. It shows a beam in its simplest form |

![Two photon beams skimming past the lung and heart in the breast case](images/therapy-breast.png)

Prescriptions are typical textbook values. They are there to give the numbers a sense of size.

## What it leaves out

- Beams lie in one plane and have equal strength across their width.
- Stray electrons from the treatment machine are ignored, so skin dose reads low.
- Nuclear collisions of protons use a simple rule: 60% of the energy stays, the rest leaves.
- Breathing, daily positioning errors and repeated sessions are not modelled.
- It shows dose only. It does not predict cure or side effects.

How well it works: [Accuracy](accuracy.md#radiation-therapy)
