# Body

[README](../README.md) / Body

One digital body is used by the whole project. The scanner images it and the therapy simulator treats it.

![The digital man, one half with skin and one half showing the anatomy](images/body.png)

## What is in it

An adult man, 166 cm tall and about 67 kg.

| Layer | Contents |
|---|---|
| Outside | Skin, hair, eyes and shorts |
| Muscles | About 440 muscles and tendons, each with its own name |
| Skeleton | Skull, spine with discs, ribs, pelvis, arms, hands, legs, feet |
| Organs | Brain, eyes, airway, lungs, heart, digestive and urinary organs, glands, reproductive organs, spinal cord |
| Vessels | The main arteries and veins |
| Filling | Fat, bone marrow, blood, and the fluid around the brain and spinal cord |

A tumor can be added to the brain or to the right lung. A titanium hip can replace the left one, for the scanner only.

## Two versions of the same body

| | Surfaces | Tissue grid |
|---|---|---|
| Used by | The 3D view | Both simulators and all cross-sections |
| Made of | About a million triangles | 157 million cells of 1 × 1 × 2 mm |
| Each piece knows | Its name | Its organ and its material |

Surfaces look smooth but are hollow. Physics needs to know what is at every point inside, and that is what the grid is for. Both come from the same source, and a test checks that they line up.

## How the grid is made

1. **Fill the surfaces.** Each of the 900 or so closed surfaces becomes a solid block of cells.
2. **Stack them in order.** Where two parts overlap, the more specific one wins.
3. **Add the insides.** Bones get a hard shell around spongy bone, and the long ones a marrow core. The heart gets blood, the stomach and bowel get gas.
4. **Fill what is left.** Small gaps between muscles become muscle. The rest becomes fat, under 2 mm of skin.
5. **Mark the arms.** They are left out of scans and treatments, as if raised.

The code is in `scripts/body/`. The browser reads the result with `src/body/model/anatomy.ts`.

## What was changed

BodyParts3D contains surfaces of one man. This project added or altered the following:

- **Face and head:** reshaped nose, brow, cheeks, lips and chin, new eye openings, brown eyes, beard, eyebrows and hair. The aim was a South Asian man who is clearly not the person in the source.
- **Skin:** a brown skin tone, and a real thickness.
- **Added tissue:** fat, marrow, blood, brain and spinal fluid, spinal cord, air in the airway and gas in the bowel.
- **Repairs:** five slices near the knees where the source skin did not close, and gaps between neighboring organs.
- **Simplification:** fewer triangles, so that the page loads quickly.
- **Shorts:** added for display. They can be switched off, and neither simulator sees them.

## How it compares with a typical man

The reference man of ICRP Publication 89 is 176 cm and 73 kg. This one is shorter, so slightly smaller organs are expected.

| | Here | Reference man |
|---|---|---|
| Weight | 67 kg | 73 kg |
| Muscle | 25.0 kg | 29 kg |
| Skin | 3.1 kg | 3.3 kg |
| Brain | 1.32 kg | 1.45 kg |
| Liver | 1.67 kg | 1.8 kg |
| Lungs | 0.81 kg | 1.2 kg |
| Kidneys | 0.27 kg | 0.31 kg |
| Spleen | 0.19 kg | 0.15 kg |

Fat is a third of the weight, more than in a typical man. Every space the source leaves empty is filled with fat, including some that would hold small vessels, nerves and connective tissue.

## What the tissues are made of

Each of the 14 materials has a density and a list of chemical elements, taken from ICRU reports 44 and 46. The way each element absorbs radiation comes from NIST tables:

| Data | Source | Used by |
|---|---|---|
| X-ray and gamma-ray absorption | NIST XCOM | CT scanner, photon beams |
| Electron slowing | NIST ESTAR | Monte Carlo |
| Proton slowing | Bethe formula, checked against NIST PSTAR | Proton beams |

`npm run data:materials` rebuilds `src/body/model/materials.json` from these sources.

## What it leaves out

- It is one adult man, not an average.
- Small vessels, nerves and lymph nodes are missing.
- Each organ has one or two materials. Real organs vary inside.
- Curved edges are made of 1 mm steps. [Accuracy](accuracy.md#measuring) shows how little this changes a ray.
- Nothing moves. There is no breathing or heartbeat.

## Rebuild it

The finished files are already in `src/body/data/`, so you only need this to change the body.

```bash
git clone --depth 1 https://github.com/Kevin-Mattheus-Moerman/BodyParts3D .cache/BodyParts3D-main
```

```bash
pip install -r scripts/requirements.txt
```

```bash
npm run data:body
```

It takes about three minutes.
