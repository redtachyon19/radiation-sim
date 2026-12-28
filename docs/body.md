# Body

[README](../README.md) / Body

Two digital bodies, a man and a woman, are used by the whole project. The scanner images them and the therapy simulator treats them.

![The digital man without his skin: skeleton, organs and vessels](images/body.png)

## What is in it

An adult man, 166 cm tall and 67 kg, and an adult woman, 161 cm tall and 58 kg.

| Layer | Contents |
|---|---|
| Outside | Skin, hair and eyes |
| Muscles | About 440 muscles and tendons, each with its own name |
| Skeleton | Skull, spine with discs, ribs, pelvis, arms, hands, legs, feet |
| Organs | Brain, eyes, airway, lungs, heart, digestive and urinary organs, glands, reproductive organs, spinal cord |
| Vessels | The main arteries and veins |
| Filling | Fat, bone marrow, blood, and the fluid around the brain and spinal cord |

A tumor can be added to the brain or the right lung, and to the woman's left breast. A titanium hip can replace the left one, for the scanner only.

## Two versions of the same body

| | Surfaces | Tissue grid |
|---|---|---|
| Used by | The 3D view | Both simulators and all cross-sections |
| Made of | About 900,000 triangles | About 150 million cells of 1 × 1 × 2 mm |
| Each piece knows | Its name | Its organ and its material |

Surfaces look smooth but are hollow. Physics needs to know what is at every point inside, and that is what the grid is for. Both come from the same source, and a test checks that they line up.

## How the grid is made

1. **Fill the surfaces.** Each of the 900 or so closed surfaces becomes a solid block of cells.
2. **Stack them in order.** Where two parts overlap, the more specific one wins.
3. **Add the insides.** Bones get a hard shell around spongy bone, and the long ones a marrow core. The heart gets blood, the stomach and bowel get gas.
4. **Fill what is left.** Small gaps between muscles become muscle. The rest becomes fat, under 2 mm of skin.
5. **Mark the arms.** They are left out of scans and treatments, as if raised.

The code is in `scripts/body/`. The browser reads the result with `src/body/model/anatomy.ts`.

## How the woman is made

![The digital woman without her skin](images/body-female.png)

BodyParts3D has only a man, and no open female model has a complete skeleton and named muscles. So the woman starts from his 900 parts, and each is reshaped before the grid is filled.

1. **Reshape.** Every point is moved by a rule that depends on its height and on whether it is skin, bone or muscle. Shoulders, ribs and limbs get narrower, the pelvis gets wider and the waist gets smaller. Muscles shrink more than bones, and the space they leave becomes fat.
2. **Swap organs.** The prostate, testes, seminal vesicles and penis are removed. The uterus, cervix, ovaries, tubes and milk glands come from the Human Reference Atlas and are lined up using the pubic bone and sacrum. The vagina and urethra are shaped here to connect them.
3. **Make room.** The bladder and bowel are moved aside so that they do not run through the uterus.
4. **Shape the outside.** Breasts, vulva, hips and thighs are formed on the skin.
5. **Face and hair.** The nose, brow, jaw, lips and eyes are reshaped, and she has long hair.

The proportions were set by hand, using measurements of one woman's CT scan as a guide. The scan itself is not in the project. She has no measured skeleton of her own, so small differences between male and female bones are missing.

## What was changed

BodyParts3D contains surfaces of one man. For both bodies, this project added or altered the following:

- **Coloring:** brown skin, black hair and eyebrows, brown eyes, natural lips, and darker nipples and genital skin. The source has no colors. The shape of the man's face and hair is unchanged.
- **Skin thickness:** a real 2 mm layer.
- **Added tissue:** fat, marrow, blood, brain and spinal fluid, spinal cord, air in the airway and gas in the bowel.
- **Repairs:** five slices near the knees where the source skin did not close, and gaps between neighboring organs.
- **Simplification:** fewer triangles, so that the page loads quickly.

## How they compare with typical adults

ICRP Publication 89 describes a reference man of 176 cm and a reference woman of 163 cm. Both bodies here are shorter, so slightly smaller organs are expected.

| | Man here | Reference man | Woman here | Reference woman |
|---|---|---|---|---|
| Weight | 67 kg | 73 kg | 58 kg | 60 kg |
| Muscle | 25.0 kg | 29 kg | 18.4 kg | 17.5 kg |
| Skin | 3.1 kg | 3.3 kg | 2.8 kg | 2.3 kg |
| Brain | 1.32 kg | 1.45 kg | 1.17 kg | 1.3 kg |
| Liver | 1.67 kg | 1.8 kg | 1.25 kg | 1.4 kg |
| Lungs | 0.81 kg | 1.2 kg | 0.62 kg | 0.95 kg |
| Kidneys | 0.27 kg | 0.31 kg | 0.21 kg | 0.28 kg |
| Spleen | 0.19 kg | 0.15 kg | 0.14 kg | 0.13 kg |
| Uterus with cervix | | | 0.04 kg | 0.08 kg |

Fat is 34% of the man's weight and 41% of the woman's, more than is typical. Every space the source leaves empty is filled with fat, including some that would hold small vessels, nerves and connective tissue.

## What the tissues are made of

Each of the 14 materials has a density and a list of chemical elements, taken from ICRU reports 44 and 46. The way each element absorbs radiation comes from NIST tables:

| Data | Source | Used by |
|---|---|---|
| X-ray and gamma-ray absorption | NIST XCOM | CT scanner, photon beams |
| Electron slowing | NIST ESTAR | Monte Carlo |
| Proton slowing | Bethe formula, checked against NIST PSTAR | Proton beams |

`npm run data:materials` rebuilds `src/body/model/materials.json` from these sources.

## What it leaves out

- They are two particular bodies, not averages.
- The woman's bones and muscles are reshaped male ones.
- Small vessels, nerves and lymph nodes are missing.
- Each organ has one or two materials. Real organs vary inside.
- Curved edges are made of 1 mm steps. [Accuracy](accuracy.md#measuring) shows how little this changes a ray.
- Nothing moves. There is no breathing or heartbeat.

## Rebuild them

The finished files are already in `src/body/data/`, so you only need this to change a body.

```bash
git clone --depth 1 https://github.com/Kevin-Mattheus-Moerman/BodyParts3D .cache/BodyParts3D-main
```

```bash
git clone --depth 1 --filter=blob:none --no-checkout https://github.com/hubmapconsortium/ccf-releases .cache/ccf
```

```bash
git -C .cache/ccf checkout HEAD -- 'v1.3/models/VH_F_*' 'v1.3/models/3d-vh-f-mammary-*' && mkdir -p .cache/HuBMAP && cp .cache/ccf/v1.3/models/*.glb .cache/HuBMAP/
```

```bash
pip install -r scripts/requirements.txt
```

```bash
npm run data:body
```

It takes about six minutes. The man has to be built first, because the woman is shaped from him.
