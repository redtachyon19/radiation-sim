# Body

[README](../README.md) / Body

Two digital bodies, a man and a woman, are used by the whole project. The scanner images them and the therapy simulator treats them.

![The digital man without his skin: skeleton, organs and vessels](images/body.png)

## What is in it

An adult man, 173 cm tall (5 ft 8) and 76 kg, and an adult woman, 178 cm tall (5 ft 10) and 60 kg.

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
| Made of | About 900,000 triangles | About 150 million cells of about 1 × 1 × 2 mm |
| Each piece knows | Its name | Its organ and its material |

Surfaces look smooth but are hollow. Physics needs to know what is at every point inside, and that is what the grid is for. Both are made from the same shapes, and a test checks that they line up. The outline of the woman's grid follows her visible skin to within about 1 mm almost everywhere.

## Where the shapes come from

| Part | Source | License |
|---|---|---|
| The woman's visible skin, face, eyes and hair | [Panam Palmer model](https://x.com/KenjjooNSFW) by Kenjjoo (@KenjjooNSFW) | Used with the artist's permission |
| The go-between that carries the anatomy into her shape | [MakeHuman](https://github.com/makehumancommunity/makehuman) | CC0 |
| The whole man, and the woman's bones, muscles, organs and vessels | [BodyParts3D](https://github.com/Kevin-Mattheus-Moerman/BodyParts3D) | CC BY-SA 2.1 JP |
| The woman's uterus, cervix, ovaries, tubes and milk glands | [Human Reference Atlas](https://github.com/hubmapconsortium/ccf-releases) | CC BY 4.0 |

The man is the BodyParts3D body, colored and enlarged by 4.3% in every direction, from 166 cm to 173 cm. His face, hair and shape are those of the source, and his grid cells are 4.3% larger too.

BodyParts3D has no woman. MakeHuman has a good female skin and nothing inside. So this project joins them.

## How the woman is made

1. **Choose the person.** She is the Panam Palmer model. Its shape is kept: it is only scaled evenly, its arms are lowered and its legs brought in, each in one piece. A MakeHuman woman is then posed the same way and wrapped tightly around it, because the next steps need her numbered points. This is in `panam.py` and `human.py`.
2. **Match the pose.** The arms, legs, fingers and toes are turned to line up with the BodyParts3D skeleton.
3. **Match the surface.** A MakeHuman man, whose skin has the same points as hers, is wrapped tightly around the original BodyParts3D body, to within about 0.2 mm for half of the matched points and 0.7 mm for 99% of them. Every point on his skin now has a partner on hers. This is in `fit.py`.
4. **Carry the inside along.** The movement of the skin is spread smoothly through the space inside, the way heat spreads through metal. Each bone, muscle and organ moves with it. This is in `place.py`.
5. **Keep everything under the skin.** Anything that ends up closer than 2.5 mm to the surface is pushed in.
   Her bones do not go through that warp. Each keeps its shape and is only turned, moved and sized between her joints, in `bones.py`.
   Her muscles do not either. In `flesh.py` each one moves with the bones it lies on and is then fitted under her skin. The abs follow the grooves of the model's belly, the muscles around the mouth follow her lips, and the muscles of the arm and trunk are kept apart at the armpit. `fibers.py` works out which way the fibers of every muscle run and where it turns into white tendon.
   In `hips.py` the muscles of her hips and upper thighs grow outward from the thigh bone until only a normal layer of fat is left under her skin.
   In `groin.py` the lower edge of her belly wall ends on the ligament of the groin, with the muscles that bend the hip right behind it.
   Her organs move with the bones around them too, in `organs.py`: the brain with the skull, the lungs with the ribs. The milk glands are made in `glands.py`: round lobes around the nipple, between her skin and chest muscles, each with a duct that ends at the nipple.
6. **Draw the visible skin.** The 3D view shows the model itself, with its own color, relief and roughness textures, and hair with see-through strands. A switch above the view adds sweat, using the model's own sweat maps. This is in `panam.py` and `src/body/rendering/skin.ts`.

Her ribs follow the chest wall and not the breasts. The prostate, testes, seminal vesicles and penis are removed, the uterus, cervix, ovaries, tubes and milk glands are lined up using the pubic bone and sacrum, and the vagina and urethra are shaped here to connect them. The bladder and bowel are moved so that they do not run through the uterus.

![The digital woman without her skin](images/body-female.png)

## How the grid is made

1. **Fill the surfaces.** Each of the 900 or so closed surfaces becomes a solid block of cells.
2. **Stack them in order.** Where two parts overlap, the more specific one wins.
3. **Add the insides.** Bones get a hard shell around spongy bone, and the long ones a marrow core. The heart gets blood, the stomach and bowel get gas.
4. **Fill what is left.** Small gaps between muscles become muscle. The rest becomes fat, under 2 mm of skin.
5. **Mark the arms.** They are left out of scans and treatments, as if raised.

The code is in `scripts/body/`. The browser reads the result with `src/body/model/anatomy.ts`.

## What was changed

For both bodies, this project altered the sources or added the following:

- **Shape:** the man is enlarged evenly. The woman's parts are moved and stretched to fit her skin.
- **Coloring:** the man has brown skin, black hair and eyebrows, brown eyes, natural lips, and darker nipples and genital skin. The woman's colors come from her skin model.
- **Hair:** the woman's hair, eyebrows and eyelashes come with her skin model.
- **Skin thickness:** a real 2 mm layer.
- **Added tissue:** fat, marrow, blood, brain and spinal fluid, spinal cord, air in the airway and gas in the bowel.
- **Repairs:** five slices near the knees where the man's source skin did not close, and gaps between neighboring organs.
- **Simplification:** fewer triangles, so that the page loads quickly.

## How they compare with typical adults

ICRP Publication 89 describes a reference man of 176 cm and a reference woman of 163 cm. The man here is a little shorter. The woman is taller but slim, with a narrow chest, so her lungs are smaller than the reference.

| | Man here | Reference man | Woman here | Reference woman |
|---|---|---|---|---|
| Weight | 76 kg | 73 kg | 60 kg | 60 kg |
| Muscle | 28.4 kg | 29 kg | 20.0 kg | 17.5 kg |
| Skin | 3.5 kg | 3.3 kg | 3.4 kg | 2.3 kg |
| Brain | 1.45 kg | 1.45 kg | 1.10 kg | 1.3 kg |
| Liver | 1.90 kg | 1.8 kg | 1.31 kg | 1.4 kg |
| Lungs | 0.91 kg | 1.2 kg | 0.53 kg | 0.95 kg |
| Kidneys | 0.30 kg | 0.31 kg | 0.20 kg | 0.28 kg |
| Spleen | 0.21 kg | 0.15 kg | 0.14 kg | 0.13 kg |
| Uterus with cervix | | | 0.05 kg | 0.08 kg |

The 3D view has a layer for the fat under the skin, made from the tissue grid by `fat.py`. It is at least 2.4 mm thick everywhere, so it can cover a muscle that lies closer to the skin than that.

Fat is 34% of the man's weight and 36% of the woman's, more than is typical. Every space the source leaves empty is filled with fat, including some that would hold small vessels, nerves and connective tissue.

## What was added to the woman

The sources lack some parts, so `extra.py` builds them after everything else is in place:

| File | What it makes | How |
|---|---|---|
| `throat.py` | Thyroid, salivary glands, tongue, throat, voice box, aortic valve | Simple shapes pressed into the room between the bones and muscles. The voice box and the valve come from HuBMAP. |
| `net.py` | Vessels of the limbs, head, chest wall, gut and liver, and the main nerves | Each one takes the cheapest way between landmarks, where gaps between muscles are cheap and bone is expensive (`ways.py`). The liver's vessels come from HuBMAP. |
| `lymph.py` | Lymph nodes by group, the channels between them and the thoracic duct | Each node starts at the usual place of its group and moves to the nearest free spot. It needs the vessels from `net.py`. |
| `joints.py` | Ligaments, the pads in the knees, joint cartilage | Bands between two places on two bones, and thin layers where two bones face each other |

`solids.py` runs `extra.py` by itself. To change only these parts, run `extra.py` with `throat`, `net`, `joints` or `lymph`, then `solids.py --extra`.

The bumps, color patches and wet film on the organs in the 3D view are drawn by `src/body/rendering/surface.ts`. They are for looks only.

## What the tissues are made of

Each of the 14 materials has a density and a list of chemical elements, taken from ICRU reports 44 and 46. The way each element absorbs radiation comes from NIST tables:

| Data | Source | Used by |
|---|---|---|
| X-ray and gamma-ray absorption | NIST XCOM | CT scanner, photon beams |
| Electron slowing | NIST ESTAR | Monte Carlo |
| Proton slowing | Bethe formula, checked against NIST PSTAR | Proton beams |

`npm run data:materials` rebuilds `src/body/model/materials.json` from these sources.

## What it leaves out

- The man is one particular body, not an average. The woman is a designed body, not a real person.
- The woman's bones, muscles and organs are male ones, stretched to fit a skin they were not measured with.
- The smallest vessels and nerves are missing. The man has only the vessels of his trunk, and no nerves, ligaments or lymph nodes.
- The woman's limb vessels, nerves, ligaments and lymph nodes are placed by rule, not scanned. They follow the usual course, but no real person's exact one.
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
git clone --depth 1 https://github.com/makehumancommunity/makehuman .cache/makehuman-source
```

```bash
git clone --depth 1 https://github.com/makehumancommunity/mpfb2 .cache/mpfb2-source
```

```bash
mkdir -p .cache/MakeHuman && cp -r .cache/makehuman-source/makehuman/data/{3dobjs,targets,rigs} .cache/MakeHuman/ && cp -r .cache/mpfb2-source/src/mpfb/data/textures .cache/MakeHuman/masks
```

```bash
pip install -r scripts/requirements.txt
```

```bash
npm run data:body
```

It takes about five minutes. The skin fit comes first, because the woman uses it.

The woman needs Kenjjoo's model, which is not included. Put `Panam Palmer.blend` and its `textures` folder in `.cache/Panam/`, then read it with Blender:

```bash
blender -b --factory-startup --disable-autoexec ".cache/Panam/Panam Palmer.blend" -P scripts/body/panam_blend.py -- "$PWD/.cache/Panam/panam.npz"
```

```bash
npm run data:skin
```

The last command rebuilds only the visible skin. `npm run data:female` rebuilds everything inside her as well.
