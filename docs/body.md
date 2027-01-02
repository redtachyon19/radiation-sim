# Body

[README](../README.md) / Body

Two digital bodies, a complete woman and a male pelvis, are used by the whole project. The scanner images them and the therapy simulator treats them.

![The digital woman without her skin: skeleton, organs and vessels](images/body-female.png)

## What is in it

An adult woman, 178 cm tall (5 ft 10) and 60 kg, who has everything in the table. The male pelvis is 39 cm long, from just under the ribs to the upper thighs, and has only the parts that lie there.

| Layer | Contents |
|---|---|
| Outside | Skin, hair and eyes |
| Muscles | About 440 muscles and tendons, each with its own name |
| Skeleton | Skull, spine with discs, ribs, pelvis, arms, hands, legs, feet |
| Organs | Brain, eyes, airway, lungs, heart, digestive and urinary organs, glands, reproductive organs, spinal cord |
| Vessels | The main arteries and veins |
| Filling | Fat, bone marrow, blood, and the fluid around the brain and spinal cord |

A tumor can be added to the woman's brain, right lung or left breast. The whole skeleton can be made of titanium, for the scanner and for treatment.

## Two versions of the same body

| | Surfaces | Tissue grid |
|---|---|---|
| Used by | The 3D view | Both simulators and all cross-sections |
| Made of | Triangles | Cells of about 1 × 1 × 2 mm |
| Each piece knows | Its name | Its organ and its material |

Surfaces look smooth but are hollow. Physics needs to know what is at every point inside, and that is what the grid is for. Both are made from the same shapes, and a test checks that they line up. The outline of the woman's grid follows her visible skin to within about 1 mm almost everywhere.

## Where the shapes come from

| Part | Source | License |
|---|---|---|
| The woman's visible skin, face, eyes and hair | [Panam Palmer model](https://smutba.se/project/f9de7df4-33d3-4b2f-8e6b-3dc7c18d71dc/) by [Kenjjoo (@KenjjooNSFW)](https://x.com/KenjjooNSFW) | Used with the artist's permission |
| The skin of the male pelvis | [Jason Duval model](https://smutba.se/project/ee2ae1e2-f509-49a4-ab65-0759c9cae9ad/) by [@Ryst_XXX](https://x.com/Ryst_XXX) | No formal license recorded. The artist asks to be tagged in anything made with it |
| The go-between that carries the anatomy into their shapes | [MakeHuman](https://github.com/makehumancommunity/makehuman) | CC0 |
| The other bones, muscles, organs and vessels of both | [BodyParts3D](https://github.com/Kevin-Mattheus-Moerman/BodyParts3D) | CC BY-SA 2.1 JP |
| The woman's hip bones and sacrum, uterus, cervix, ovaries, tubes, kidneys, ureters, milk glands and the insides of her eyes | [Human Reference Atlas](https://github.com/hubmapconsortium/ccf-releases) | CC BY 4.0 |
| The surface pictures of the organs, bones and other tissues in the 3D view (`src/body/data/organ-textures/`) | Generated with ChatGPT for this project | – |

The bodies are for education, not for medical use. The full notices are in [src/body/data/LICENSE.md](../src/body/data/LICENSE.md). Seven organ models from [thebuggeddev/anatomy](https://github.com/thebuggeddev/anatomy) are kept in `archive/`, but the site does not use them.

BodyParts3D has everything inside a man, but a plain skin, and it has no woman. The two skin models have nothing inside. So this project joins them.

## How the male pelvis is made

A whole man is built first, because the fit needs his whole skin. Then his pelvis is cut out.

1. **Choose the person.** He is the Jason Duval model, without its cap, clothes, long beard, body hair and tattoo. It is scaled evenly. Its arms are lowered and bent a little at the elbows, its legs are brought in, and its penis is lowered to a resting pose and made shorter. Where the upper arms press against the chest, both are flattened halfway, which is out of sight.
2. **Match the surface.** A MakeHuman man is wrapped tightly around the original BodyParts3D body, and around the model. Every point on one skin now has a partner on the other.
3. **Place the bones.** The two hip bones and the sacrum are turned, moved and evenly sized as one piece, with at least about 9 mm of cover under the skin. The thigh bones hang from their sockets, and each vertebra of the lower back keeps its shape. This is in `girdle.py`.
4. **Carry the inside along.** This works as it does for the woman, below, but the bones from the step before stay fixed. So the organs, vessels and muscles settle between his bones and his skin. The arms and the trunk are carried separately, because they touch at the armpits but do not move together. The penis and testes move into the model's own.
5. **Fill him out.** The muscles come from a slimmer man, so a layer of fat up to 4 cm thick would be left over them. The outside of all muscles together moves out until about 1 cm is left between them and the outside of the skin. The bones and organs stay where they are, the hollows between the muscles shrink, and the muscles in between get thicker. This is in `brawn.py`.
6. **Join the bowel to the skin.** The skin model has an opening with a short canal and a pocket behind it. The model has the canal pressed shut, so its walls are first moved apart to a round opening. `OPEN` in `outlet.py` is its radius, 2.5 mm. The ring muscle lies flat under the skin around it. The end of the rectum is bent around that canal. The prostate and what lies beside it move forward to make room, and the muscles of the pelvic floor go around it. This is in `outlet.py`.
7. **Hang the testes.** The source's testes are small, and the model's joint for them is near the neck of the scrotum. They are made 16 ml each and hang near its lower end. The scrotum and the penis have loose tissue under the skin instead of fat. This is in `scrotum.py`.
8. **Place the inside of the penis.** The erectile tissue, the glans and the urethra are carried along one smooth line through the middle of the skin of the Flaccid preset, cut by cut, so they keep touching each other. The glans and the tissue of the shaft are built anew in `erectile.py`: with the shaft straight, all that lies more than about 1 mm under the skin of the model is tissue, and a dome from the rim of the glans divides the two. Only the roots keep the shape of the source. In the 3D view, the outside of the glans is the model's own, with its slit and its part of the picture of the skin (`pelvis.py`). The urethra ends at the slit that the model has. The roots stay on the pubic bones, and the middle of the root goes down to lie under the prostate. This is in `shaft.py`. For any other resting shape that hangs down, they follow the seven bones of the shaft, just as the skin does (`follow.py`). `presets.py save` does that in seconds, without a new build. The CT scan still needs `npm run data:male`.
9. **Cut out the pelvis.** Everything above 109 cm and below 70 cm is cut off, along with the hands. The cut ends get a flat face that shows the tissues there. This takes his files from 41 MB to under 5 MB.

The code is in `jason.py`, `girdle.py`, `fit.py`, `place.py`, `brawn.py`, `outlet.py`, `scrotum.py`, `shaft.py`, `follow.py` and `pelvis.py`. To cut him somewhere else, change the two heights in `pelvis.py` and in `anatomy.ts`, then run `npm run data:pelvis`. It takes seconds.

### The Flaccid and Erect presets

The man has two shapes, Flaccid and Erect, and the 3D view can move smoothly from one to the other. Set them in the editor at `/tools/penis-editor.html` while the dev server runs, with **Save to Flaccid** and **Save to Erect**.

`presets.py` bends the model anew for nine steps between the two and saves how far each point of the skin, the hair and the inside moves. This takes about a second, and saving a preset does it by itself. Body and CT share the selected state. The cross-section and scanner load the matching voxel grid. Therapy uses the baseline Flaccid grid. Switching states is immediate. After editing the saved dimensions, rebuild both grids with `npm run data:male`.

### The openings of the woman's organs

The vaginal channel defaults to 100% and the anal channel to 0%. Opening scales the channel diameters. The external mesh preview is at `/tools/vagina-editor.html`. Internal channel dimensions are stored separately in `scripts/body/openings.json`. A full build assigns air to CT voxel centers inside each channel within its original organ. Sub-voxel openings may disappear. The urethra stays filled on CT. The external skin rig is unchanged.

## How the woman is made

1. **Choose the person.** She is the Panam Palmer model. Its shape is kept: it is only scaled evenly, its arms are lowered and its legs brought in, each in one piece. A MakeHuman woman is then posed the same way and wrapped tightly around it, because the next steps need her numbered points. This is in `panam.py` and `human.py`.
2. **Match the pose.** The arms, legs, fingers and toes are turned to line up with the BodyParts3D skeleton.
3. **Match the surface.** A MakeHuman man, whose skin has the same points as hers, is wrapped tightly around the original BodyParts3D body, to within about 0.2 mm for half of the matched points and 0.7 mm for 99% of them. Every point on his skin now has a partner on hers. This is in `fit.py`.
4. **Carry the inside along.** The movement of the skin is spread smoothly through the space inside, the way heat spreads through metal. Each bone, muscle and organ moves with it. This is in `place.py`.
5. **Keep everything under the skin.** Anything that ends up closer than 2.5 mm to the surface is pushed in.
   Her bones do not go through that warp. Each keeps its shape and is only turned, moved and sized between her joints, in `bones.py`.
   Her hip bones, sacrum and tailbone are those of a real woman, from HuBMAP. `basin.py` seats them in her and works out how each spot of the man's bones moves to the same spot on hers, so that the muscles on them come along.
   Her muscles do not either. In `flesh.py` each one moves with the bones it lies on and is then fitted under her skin. The abs follow the grooves of the model's belly, the muscles around the mouth follow her lips, and the muscles of the arm and trunk are kept apart at the armpit. `fibers.py` works out which way the fibers of every muscle run and where it turns into white tendon.
   In `hips.py` the muscles of her hips and upper thighs grow outward from the thigh bone until only a normal layer of fat is left under her skin.
   In `groin.py` the lower edge of her belly wall ends on the ligament of the groin, with the muscles that bend the hip right behind it.
   Her organs move with the bones around them too, in `organs.py`: the brain with the skull, the lungs with the ribs. The milk glands are made in `glands.py`: round lobes around the nipple, between her skin and chest muscles, each with a duct that ends at the nipple.
6. **Draw the visible skin.** The 3D view shows the model itself, with its own color, relief and roughness textures, and hair with see-through strands. A switch above the view adds sweat, using the model's own sweat maps. This is in `panam.py` and `src/body/rendering/skin.ts`.
7. **Check everything against the skin.** Making the parts lighter for the 3D view can put a corner or the middle of a triangle outside. `under.py` checks the muscles, fat, vessels, ligaments and the end of the rectum against the skin that the app draws, and moves what is too close. It runs for both bodies.

Her ribs follow the chest wall and not the breasts. The prostate, testes, seminal vesicles and penis are removed.

Her uterus, cervix, ovaries, tubes and ureters keep the places that they had in the pelvis they came with. That woman was old, so the uterus and ovaries are enlarged to the size they have in a younger adult. The bladder and urethra are shaped here to fit between them, and the bowel is lifted to lie on top. This is in `female.py`.

Her organs come from several people, so some of them pressed into their neighbors. In `apart.py` the softer one gives way, as it does in a real body: the liver, for example, has a hollow where the right kidney lies. The pancreas grows to a normal size there, but only where it has room.

The skin model has its own vulva, vaginal canal and anal canal, and her organs are joined to those. The vulva is only part of the skin, with the model's own texture, so the half view shows the ends of the vagina and urethra where the skin is cut away. The urethra curves forward from the bladder and ends around the model's own small opening in front of the vagina. The vagina is a wall around the model's canal up to the cervix, and the rectum and its ring muscle are bent around the model's anal canal in `outlet.py`. In `openings.py` the last part of the rectum becomes a wall around that canal, and it ends at the skin. If the model changes there, both follow after a rebuild.

![The digital woman without her skin](images/body-female.png)

## How the grid is made

1. **Fill the surfaces.** Each of the 900 or so closed surfaces becomes a solid block of cells.
2. **Stack them in order.** Where two parts overlap, the more specific one wins.
3. **Add the insides.** Bones get a hard shell around spongy bone, and the long ones a marrow core. The heart gets blood, the stomach and bowel get gas.
4. **Fill what is left.** Small gaps between muscles become muscle. The rest becomes fat, under 2 mm of skin.
5. **Mark the arms.** They are left out of treatments, as if raised, and of scans unless they are turned on.
6. **Add the small vessels.** `vessel_grid.py` puts the finished vessels of the 3D view into the grid, for both shapes of the man. A cell becomes blood when a vessel fills at least half of it. Vessels much thinner than a cell are therefore only in the 3D view.

The code is in `scripts/body/`. The browser reads the result with `src/body/model/anatomy.ts`.

## What was changed

For both bodies, this project altered the sources or added the following:

- **Shape:** all parts are moved and stretched to fit the two skins. The man is then enlarged by 4.3%.
- **Coloring:** the colors come from the skin models, made a little darker.
- **Hair:** hair, eyebrows and eyelashes come with the skin models.
- **Skin thickness:** a real 2 mm layer.
- **Added tissue:** fat, marrow, blood, brain and spinal fluid, spinal cord, air in the airway and gas in the bowel.
- **Repairs:** gaps between neighboring organs.
- **Simplification:** fewer triangles, so that the page loads quickly.

## How they compare with typical adults

ICRP Publication 89 describes a reference woman of 163 cm. The woman here is taller but slim, with a narrow chest, so her lungs are smaller than the reference.

| | Woman here | Reference woman |
|---|---|---|
| Weight | 60 kg | 60 kg |
| Muscle | 25.4 kg | 17.5 kg |
| Skin | 3.4 kg | 2.3 kg |
| Brain | 1.17 kg | 1.3 kg |
| Liver | 1.20 kg | 1.4 kg |
| Lungs | 0.60 kg | 0.95 kg |
| Kidneys | 0.30 kg | 0.28 kg |
| Spleen | 0.13 kg | 0.13 kg |
| Uterus with cervix | 0.07 kg | 0.08 kg |

The 3D view has a layer for the fat under the skin, made from the tissue grid by `fat.py`. It is at least 2.4 mm thick everywhere, so it can cover a muscle that lies closer to the skin than that.

Fat is 28% of her weight. Every space the source leaves empty is filled with fat, including some that would hold small vessels, nerves and connective tissue.

## What was added to the woman

The sources lack some parts, so `extra.py` builds them after everything else is in place:

| File | What it makes | How |
|---|---|---|
| `throat.py` | Thyroid, salivary glands, tongue, throat, voice box, aortic valve | Simple shapes pressed into the room between the bones and muscles. The voice box and the valve come from HuBMAP. |
| `net.py` | Vessels of the limbs, head, chest wall, gut and liver, and the main nerves | Each one takes the cheapest way between landmarks, where gaps between muscles are cheap and bone is expensive (`ways.py`). The liver's vessels come from HuBMAP. |
| `lymph.py` | Lymph nodes by group, the channels between them and the thoracic duct | Each node starts at the usual place of its group and moves to the nearest free spot. It needs the vessels from `net.py`. |
| `inner.py` | Bile ducts, the cavity and ligaments of the uterus, inner ears, tear glands, the bag around the heart, the omentum | Simple shapes between landmarks on the organs and bones around them. The insides of the eyes come from HuBMAP. |
| `joints.py` | Ligaments, the pads in the knees, joint cartilage | Bands between two places on two bones, and thin layers where two bones face each other. Behind the neck and between the spines of the vertebrae they are upright sheets that fill the gap between the bones. |

`solids.py` runs `extra.py` by itself. To change only these parts, run `extra.py` with `throat`, `net`, `joints`, `lymph` or `inner`, then `solids.py --extra`.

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

- Both are designed bodies, not real people.
- Most bones, muscles and organs of both come from one man, stretched to fit skins they were not measured with. The woman's pelvis, kidneys and reproductive organs come from one woman.
- The small parts in `inner.py` are simplified. The inner ear and the bile ducts show where things are and how they connect, not their exact shape.
- The smallest vessels and nerves are missing. The male pelvis has no nerves, ligaments or lymph nodes.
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

The card on the home screen draws the same body with smaller copies of these files. `light.py` makes them: every part stays, with fewer triangles and smaller pictures. The commands above make them again. To make only the copies, which takes less than a minute:

```bash
npm run data:light
```

The male pelvis needs the Jason Duval model, which is not included either. This reads it without Blender:

```bash
mkdir -p .cache/Jason && cp -r "path/to/Jason_Duval_model/textures" .cache/Jason/ && python3 scripts/body/jason_blend.py "path/to/Jason_Duval_model/Jason Duval nude.blend" .cache/Jason/jason.npz
```

`npm run data:skin` rebuilds only the woman's visible skin. `npm run data:female` rebuilds everything inside her as well.
