"""The woman's skin: the "Panam Palmer" 1.3a model by Kenjjoo (@KenjjooNSFW), https://x.com/KenjjooNSFW, used with the artist's permission.

The model keeps its shape. It is only scaled evenly, with its arms lowered and its legs brought in so that it fits the scanner, and everything inside is made to fit it:

    python3 panam.py wrap    wraps the MakeHuman body around the model, so that solids.py, tissues.py and export.py fill it with anatomy
    python3 panam.py save    writes the skin, eyes, hair and textures for the 3D view
"""
from pathlib import Path
import os
import sys

os.environ['SEX'] = 'female'

import numpy as np

import human
from human import ROOT, wrapped_file
from mesh import around, arranged, cut, finer, matches, normals_of, triangles, write
from mesh import picture as image

FILES = ROOT / 'Panam'
HEIGHT = 1600
ARM_ANGLE = 15
LEG_TURN = 6.5
SKIN = ('BODY', 'FACE', 'EyeSocket', 'Fingernails', 'Toenails', 'GENS')


def load():
    model = dict(np.load(FILES / 'panam.npz'))
    # The preview base already includes pussyOpen 19% and anusOpen 8%.
    # Copy affected vertices in mm so repeated loads never stack the weights.
    points = model['body_points']
    with Path(__file__).with_name('panam-preview.bin').open('rb') as stream:
        count, _ = np.fromfile(stream, '<u4', 2)
        if count != len(points):
            raise ValueError('Preview and body vertex counts differ')
        base, first, second = np.fromfile(stream, '<f4', 3 * points.size).reshape(3, -1, 3)
    affected = np.any((first != 0) | (second != 0), axis=1)
    target = base[affected] * 1000
    expected = points[affected] + 1000 * (0.19 * first[affected] + 0.08 * second[affected])
    if not np.allclose(expected, target, atol=0.001, rtol=0):
        raise ValueError('Preview preset does not match the source body')
    points[affected] = target
    return model


def material(model, key, *starts):
    names = model[f'{key}_materials'].tolist()
    return np.isin(model[f'{key}_material'], [i for i, n in enumerate(names) if n.startswith(starts) and 'teeth' not in n])


def mouth(model):
    return max(i for i, n in enumerate(model['body_materials'].tolist()) if n == 'FACE')


def placed(model):
    return arranged(model, 'female', ('hair', 'brows', 'lashes'), HEIGHT, ARM_ANGLE, LEG_TURN)


def wrap():
    from fit import mask_of
    model = load()
    parts, bones = placed(model)
    names = model['body_materials'].tolist()
    points, quads, _, kind = finer(model, parts['body'], 'body', material(model, 'body', *SKIN), 1)
    facing = normals_of(points, quads)
    if np.einsum('ij,ij->i', points - points.mean(0), facing).mean() < 0:
        facing = -facing
    closed = np.isin(kind, [mouth(model), *(i for i, n in enumerate(names) if n.startswith(('GENS', 'EyeSocket')))])
    outer = np.setdiff1d(np.unique(quads[~closed]), np.unique(quads[closed]))
    goal, facing = points[outer], facing[outer]

    ball = parts['body'][np.unique(model['body_quads'][material(model, 'body', 'Sclera')])]
    wrapped, full, flat, used, quads_all = around('female', goal, facing, matches(bones), ball, HEIGHT)

    # The chest wall behind the breasts: the same step back as in the MakeHuman body, scaled by how far the model's breasts stand out.
    def stands(p):
        tip = p[used][np.argmin(np.where(np.abs(full[used][:, 0]) > 40, p[used][:, 1] + 1e3 * (sampled < 0.6), 1e9))]
        middle = p[used][(np.abs(p[used][:, 0]) < 12) & (np.abs(p[used][:, 2] - tip[2]) < 12)][:, 1].min()
        return middle - tip[1]
    sampled = mask_of('aureolae')[used]
    ratio = float(np.clip(stands(wrapped) / stands(full), 0.5, 1.6))
    print('breasts stand out', round(stands(full)), 'mm before and', round(stands(wrapped)), 'mm now')
    wrapped_file('female').parent.mkdir(parents=True, exist_ok=True)
    np.savez(wrapped_file('female'), points=wrapped, flat=wrapped + ratio * (flat - full), ratio=ratio)
    print('shape', wrapped[used].min(0).round(), wrapped[used].max(0).round(), 'litres', round(human.volume(wrapped, quads_all), 1))


def picture(name, size, mode='RGB'):
    return image(FILES / 'textures' / name, size, mode)


def textures(out):
    """Color, relief and roughness for each part of the skin, and see-through strands for the hair, brows and lashes."""
    from PIL import Image
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob('*.webp'):
        old.unlink()
    for part, color, relief, shine in (('head', 'PanamHead_D.png', 'MichelleFace_NM_1001.png', None), ('torso', 'PanamTorso_D.png', 'MichelleTorsoFit_NM_1002.png', 'BODY---torso.S.jpg'),
                                       ('legs', 'PanamLegs_D.png', 'MichelleLegsFit_NM_1003.png', 'BODY---legs.S.jpg'), ('arms', 'PanamArms_D.png', 'MichelleArmsFit_NM_1004.png', 'BODY---arms.S.jpg')):
        picture(color, 4096 if part in ('head', 'torso') else 3072).save(out / f'{part}-color.webp', quality=95)
        picture(relief, 4096).save(out / f'{part}-relief.webp', quality=92)
        if shine:
            # These parts come with a map of how strongly they shine. Stronger shine is read as smoother skin.
            shiny = np.asarray(picture(shine, 2048, 'L')).astype(float)
            rough = 0.58 - 0.9 * (shiny - np.median(shiny)) / 255
        else:
            rough = np.asarray(picture('PanamHead_R.png', 2048, 'L')).astype(float) / 255
            rough = 0.56 + 0.9 * (rough - np.median(rough))
        rough = np.clip(rough, 0.32, 0.85)
        Image.fromarray(np.repeat((rough * 255).astype(np.uint8)[..., None], 3, 2)).save(out / f'{part}-rough.webp', quality=80)
    for part, name in (('head', 'head'), ('torso', 'torso'), ('legs', 'legs'), ('arms', 'arm')):
        # Red is where the skin is wet, green is how high the drops stand on it.
        wet, drops = (picture(f'BODY---{name}__sweat.{k}.jpg', 3072, 'L') for k in 'RB')
        Image.merge('RGB', (wet, drops, wet)).save(out / f'{part}-sweat.webp', quality=82)
    picture('Panam_Eyes_Dtest.png', 1024).save(out / 'eyes-color.webp', quality=90)
    for part, color, mask, tint in (('hair', 'PanamHair1L_D.png', 'PanamHair1L_O.png', None), ('strands', 'PanamHair2D_D.png', 'PanamHair2D_D.png.png', None),
                                    ('brows', None, 'PanamEyebrow_O.png', (30, 23, 20)), ('lashes', None, 'PanamEyelashes_O.png', (9, 8, 8))):
        alpha = picture(mask, 1024, 'L')
        strands = Image.new('RGB', alpha.size, tint) if color is None else picture(color, 1024).resize(alpha.size)
        strands.putalpha(alpha)
        strands.save(out / f'{part}-color.webp', quality=90, exact=True)


def save():
    from export import OUT
    model = load()
    parts, _ = placed(model)
    names = model['body_materials'].tolist()
    pieces = []

    def add(organ, title, texture, points, faces, uv, normals):
        uv = uv - np.floor(uv.reshape(-1, 2).min(0) + 1e-6)
        for p, f, t, n in cut(points, faces, uv, normals):
            pieces.append((organ, title, texture, p, f, t, n))

    points, quads, corners, kind = finer(model, parts['body'], 'body', material(model, 'body', *SKIN), 1)
    normals = normals_of(points, quads)
    for texture, starts in (('head', ('FACE', 'EyeSocket')), ('torso', ('BODY---torso', 'GENS')), ('legs', ('BODY---legs', 'Toenails')), ('arms', ('BODY---arms', 'Fingernails'))):
        rows = np.isin(kind, [i for i, n in enumerate(names) if n.startswith(starts) and i != mouth(model)])
        add('skin', 'Skin', texture, points, *triangles(quads[rows], corners[rows]), normals)
    rows = kind == mouth(model)
    add('skin', 'Mouth', 'mouth', points, *triangles(quads[rows], corners[rows]), normals)

    points, quads, corners, _ = finer(model, parts['body'], 'body', material(model, 'body', 'Sclera', 'Pupils'), 2)
    add('eyes', 'Eyes', 'eyes', points, *triangles(quads, corners), normals_of(points, quads))

    head = parts['body'][np.unique(model['body_quads'][material(model, 'body', 'FACE')])]
    middle = (head.min(0) + head.max(0)) / 2
    for key, title, looks_like in (('hair', 'Hair', ('hair', 'hair', 'strands', 'hair', 'hair')), ('brows', 'Eyebrows', ('brows', 'brows')), ('lashes', 'Eyelashes', ('lashes',))):
        points, corners = parts[key], model[f'{key}_uv'][model[f'{key}_maps']]
        flat = normals_of(points, model[f'{key}_quads'])
        round_ = points - middle
        round_ /= np.linalg.norm(round_, axis=1)[:, None]
        flat *= np.where((flat * round_).sum(1) < 0, -1, 1)[:, None]
        # Flat cards lit by their own direction look like paper, so they borrow most of it from the shape of the head.
        soft = 0.65 * round_ + 0.35 * flat
        soft /= np.linalg.norm(soft, axis=1)[:, None]
        for texture in dict.fromkeys(t for t in looks_like if t):
            rows = np.isin(model[f'{key}_material'], [i for i, t in enumerate(looks_like) if t == texture])
            add('hair', title, texture, points, *triangles(model[f'{key}_quads'][rows], corners[rows]), soft)

    header = write(OUT / 'skin.bin', pieces)
    textures(OUT / 'textures')
    for h in header:
        print(h)
    print('skin', (OUT / 'skin.bin').stat().st_size // 1024, 'KB, textures', sum(f.stat().st_size for f in (OUT / 'textures').iterdir()) // 1024, 'KB')


if __name__ == '__main__':
    stages = sys.argv[1:] or ['wrap', 'save']
    if 'wrap' in stages:
        wrap()
    if 'save' in stages:
        save()
