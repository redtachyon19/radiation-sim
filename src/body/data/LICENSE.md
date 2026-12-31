# Body data

Everything in this folder, except `female/skin.bin`, `female/*-detail.bin` and `female/pancreas-tissue.jpg`, is adapted from BodyParts3D and is shared under the same license as the original,
[Creative Commons Attribution-ShareAlike 2.1 Japan](https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en).

> BodyParts3D, (c) The Database Center for Life Science licensed under CC Attribution-Share Alike 2.1 Japan

- Source: BodyParts3D 3.0 (20110915), as converted to STL by <https://github.com/Kevin-Mattheus-Moerman/BodyParts3D>
- Paper: Mitsuhashi N, Fujieda K, Tamura T, Kawamoto S, Takagi T, Okubo K. BodyParts3D: 3D structure database for anatomical concepts. Nucleic Acids Res. 2009;37:D782-5. <https://doi.org/10.1093/nar/gkn613>

The files in `female/` also contain adapted 3D reference organs (uterus, cervix, fallopian tubes, ovaries and mammary glands) from the Human Reference Atlas, used under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).

- Source: HuBMAP Consortium, CCF 3D Reference Object Library v1.3, <https://github.com/hubmapconsortium/ccf-releases>, based on the Visible Human Female of the U.S. National Library of Medicine

`female/skin.bin` (skin, eyes, hair, eyebrows and eyelashes) is adapted from the "Panam Palmer" 1.3a model by Kenjjoo, used with the artist's permission. It is not covered by the Creative Commons license above.

- Source: Kenjjoo (@KenjjooNSFW), <https://x.com/KenjjooNSFW>

In `female/`, the outline of the body in the tissue grid is made from the MakeHuman base mesh, shape targets, skeleton and masks, released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

- Source: <https://github.com/makehumancommunity/makehuman> and <https://github.com/makehumancommunity/mpfb2>

What was changed is listed in [docs/body.md](../../../docs/body.md#what-was-changed).


The display surface and material maps in `female/pancreas-detail.bin` are adapted from
[thebuggeddev/anatomy](https://github.com/thebuggeddev/anatomy/blob/HEAD/public/models/pancreas.glb)
with developer permission reported by the project owner. The surface was simplified and fitted to
the female pancreatic segmentation. No general redistribution license for the original asset is asserted.

The generated alternative in `female/pancreas-tissue.jpg` is unused. The fitted pancreas uses the embedded material maps.

The female heart, liver, lungs and kidneys detail files combine subdivided BodyParts3D
surfaces with relief and material samples from [thebuggeddev/anatomy](https://github.com/thebuggeddev/anatomy/tree/HEAD/public/models).
The project owner reports permission from the developer. This does not establish
general redistribution rights for the donor assets.
