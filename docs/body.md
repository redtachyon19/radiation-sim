# Body

[README](../README.md) / Body

One digital body is used by the whole project. The scanner images it and the therapy simulator treats it.

![The 3D body, with arms and legs in grey](images/body.png)

## What is in it

| Region | Contents |
|---|---|
| Head and neck | Skull, jaw, brain, brainstem, eyes, sinuses, airway |
| Chest | Lungs with blood vessels, heart and aorta, esophagus, ten rib pairs, breastbone, collarbones, shoulder blades |
| Abdomen | Liver, stomach, spleen, kidneys, bowel |
| Pelvis | Hip bones, femoral heads, bladder, prostate, rectum |
| Whole length | 24 vertebrae with discs, spinal cord, skin, fat, muscle |
| Arms and legs | **Work in progress.** Grey outlines only |

A tumor can be added to the brain or to the right lung. A titanium hip can replace the left one, for the scanner only.

## How it is built

Think of the body as a stack of thin slices. In any slice, every part appears as an ellipse, sometimes hollow or cut off on one side. Each part is a rule that answers one question: *at this height, where is your ellipse?*

Parts are listed in order, and later ones cover earlier ones. The lungs are placed over the chest, then the heart over the lungs.

This has three benefits:

- **No fixed resolution.** The scanner follows rays through exact shapes instead of blocks.
- **One source.** The 3D view, the scanner and the dose grid all come from the same list.
- **Small.** The whole body is a few hundred lines of text, not a large scan file.

The code is in `src/body/model/phantom.ts`.

## What the tissues are made of

Each of the 13 materials has a density and a list of chemical elements, taken from ICRU reports 44 and 46. The way each element absorbs radiation comes from NIST tables:

| Data | Source | Used by |
|---|---|---|
| X-ray and gamma-ray absorption | NIST XCOM | CT scanner, photon beams |
| Electron slowing | NIST ESTAR | Monte Carlo |
| Proton slowing | Bethe formula, checked against NIST PSTAR | Proton beams |

`npm run data:materials` rebuilds `src/body/model/materials.json` from these sources.

## What it leaves out

- It is one invented adult male, not an average or a real person.
- Organs are simplified. The bowel is a set of separate loops, and vessels outside the lungs are mostly missing.
- Nothing moves. There is no breathing or heartbeat.
