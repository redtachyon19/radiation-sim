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

The *Depth* chart shows this difference directly.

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

- **Target average** always equals *Total dose* with the fast engine, because the plan is scaled to it.
- **95% of target gets** should be close to the prescription. If it is much lower, part of the tumor is missed.
- **Outside target** adds up all dose to healthy tissue.
- **Organs**, the first chart, shows how much of each organ gets a dose. It is known as a dose-volume histogram. The target's line should stay at 100% and drop sharply at the prescription. Other lines should fall early.

- **Depth** follows beam 1 through the body, for photons and protons.
- **Across** follows the dashed line through the slice. After a Monte Carlo run it shows both engines.

A number that differs from the standard plan with real bones shows that plan's value in yellow. The compared plan is the one each case starts with, so it appears once that has been calculated.

The scale beside the slices shows which dose each color stands for, and which the two white lines mark. The arrow is the chosen point. In 3D, three shells around the dose hold at least 20%, 50% and 95% of the prescription, in the same colors as on the scale.

The slice from the feet fills the same circle as the scan, at the same size. The slices from the front and from the side are below it, beside the choice of what to treat.

## What this does to the patient

Under the pictures, each organ's dose is held against the limit hospitals plan with. *Safe* is under 80% of the limit, *Close* is from there up to the limit, and *Over* is past it, with the harm that becomes more likely. Over a limit, harm is more likely but not certain, and under it there is still a small risk.

| Organ | Limit | Harm | Source |
|---|---|---|---|
| Spinal cord | Highest dose 50 Gy | Paralysis | QUANTEC |
| Brainstem | Highest dose 54 Gy | Nerve damage | QUANTEC |
| Brain | Highest dose 60 Gy | Death of healthy brain tissue | QUANTEC |
| Eyes | Highest dose 45 Gy, for the retina | Loss of vision. The lens clouds over at much less | RTOG 0539 |
| Lungs | Average 20 Gy, and at most 30% gets 20 Gy | Inflammation | QUANTEC |
| Heart | Average 26 Gy, and at most 10% gets 25 Gy | Heart disease years later | QUANTEC |
| Esophagus | Average 34 Gy | Painful swallowing | QUANTEC |
| Ribs | Highest dose 50 Gy | A broken rib | Emami 1991 |
| Rectum | At most 50% gets 50 Gy, 35% gets 60, 25% gets 65, 20% gets 70, 15% gets 75 | Bleeding | QUANTEC |
| Bladder | At most 50% gets 65 Gy, 35% gets 70, 25% gets 75, 15% gets 80 | Bleeding and painful urination | QUANTEC |
| Bowel | At most 195 cm³ gets 45 Gy | Severe diarrhea or a blockage | QUANTEC |
| Thigh bones | Highest dose 52 Gy, for the ball of the hip | Bone that dies or breaks | Emami 1991 |
| Ovaries | Average 4 Gy, where about 30% of young women become infertile | Infertility and early menopause | Ogilvy-Stuart and Shalet 1993 |
| Testes | Average 2 Gy | Infertility that may be permanent | Ogilvy-Stuart and Shalet 1993 |
| Breast | None that is widely agreed on | | |

- The limits assume about 2 Gy a day. The same total in fewer, larger doses does more harm.
- *Highest dose* means the highest 2% of the organ, because a single point is mostly chance.
- A plan covers a slab of the body. The lungs, heart and esophagus reach outside it, so their averages are worked out for the whole organ, with no dose outside the slab.
- There is no safe dose for the heart. In women treated for breast cancer, the risk of a heart attack or similar rose by 7.4% for each gray of average dose (Darby and others, 2013).
- The bowel limit is meant for the whole space the bowel can move in. The simulator counts the bowel itself, so it reads low.
- The target counts as treated if 95% of it gets at least 90% of the prescription, and as treated except at its edge from 80%. Hospitals usually ask for more, but the cells here are 4 mm wide, which blurs the edge.
- Above 107% of the prescription the target gets too much. That is the most hospitals usually accept inside it (ICRU report 50). It matters for a small target: the lungs as a whole can stay under their limit while the tissue around the tumor is destroyed.
- The cervix usually also gets a radioactive source placed inside, which is not modelled.

Sources: [QUANTEC](https://pmc.ncbi.nlm.nih.gov/articles/PMC4041542/) (Marks and others, 2010), read from [this summary](https://en.wikibooks.org/wiki/Radiation_Oncology/Toxicity/QUANTEC). [RTOG trial limits](https://en.wikibooks.org/wiki/Radiation_Oncology/Toxicity/RTOG). [Emami and others, 1991](https://en.wikibooks.org/wiki/Radiation_Oncology/Toxicity/Emami). [Ogilvy-Stuart and Shalet, 1993](https://pmc.ncbi.nlm.nih.gov/articles/PMC1519954/). The summaries were not checked against the original papers.

## Things to try with the dose

- Lower *Total dose* until the tumor no longer gets what it needs. Then raise it and watch which organ goes over its limit first.
- In the prostate case, choose *One beam* with photons. The target is treated, but the hip pays for it.

## Presets

The presets are under the settings. Each one only sets those sliders and switches, so you can do the same by hand.

| Preset | What to notice |
|---|---|
| Standard plan | The way back from all the others |
| One beam | With photons, the thigh bone in the prostate case gets twice the dose of the target |
| Six beams around | Each path in gets little, but more of the body gets some |
| No margin | *95% of target gets* falls far below the prescription |
| Wide margin | *Outside target* about doubles |

Then turn on *Titanium skeleton*. In the prostate case the metal hips shade the target, so *95% of target gets* falls. The brain hardly changes, because the skull is thin.

## The body card

It is the same one as beside the scanner, with the same line. The green band is the part of the body the plan covers, and the line stays inside it. The yellow ring is the middle of the target. The planner opens with the case nearest to the line.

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

- The arms are raised out of the way.
- Beams lie in one plane and have equal strength across their width.
- Stray electrons from the treatment machine are ignored, so skin dose reads low.
- Nuclear collisions of protons use a simple rule: 60% of the energy stays, the rest leaves.
- Breathing, daily positioning errors and repeated sessions are not modelled.
- It holds doses against limits, which shows where harm becomes more likely. It cannot say whether one person is cured or harmed.

How well it works: [Accuracy](accuracy.md#radiation-therapy)
