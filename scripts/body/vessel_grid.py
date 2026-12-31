"""Puts the finished vessels of the 3D view into the tissue grid, so scans and treatments have them too.

The grid is made before the small branches exist, because the branches need it to find their way. This is the step that brings them back in.
A cell becomes blood when a vessel fills at least half of it. It can run again at any time, but to take away vessels that have since moved, make the grid anew first.

    SEX=female python3 vessel_grid.py    or SEX=male"""
import gzip
import json

import numpy as np

from cells import pack, unpack
from parts import SEX
from under import OUT, inside, read

# Vessels run through or along these. Bone, gas, spinal fluid, skin, eyes and other named structures keep their cells.
ROOM = {'fat', 'muscle', 'lungs', 'heart', 'liver', 'gallbladder', 'stomach', 'spleen', 'pancreas', 'kidneys', 'glands', 'bowel', 'bladder', 'rectum', 'prostate', 'testes', 'reproductive',
        'uterus', 'cervix', 'ovaries', 'vagina', 'breasts', 'thyroid', 'salivary', 'tongue', 'throat', 'linings', 'brain', 'brainstem', 'esophagus'}


def filled(corners, origin, step, size):
    """The cells that a vessel fills at least half of. Each is looked at in 16 smaller cubes."""
    fine = step[0] / 2
    parts = np.round(step / fine).astype(int)
    first = np.maximum(0, np.floor((corners.min((0, 1)) - origin) / step).astype(int) - 1)
    last = np.minimum(size, np.ceil((corners.max((0, 1)) - origin) / step).astype(int) + 1)
    if (last <= first).any():
        return None
    low = origin + first * step
    # A hair less than the full size, so that rounding cannot add a cube.
    cubes = inside(corners, low, low + ((last - first) * parts - 0.5) * fine, fine)
    n = last - first
    share = cubes.reshape(n[0], parts[0], n[1], parts[1], n[2], parts[2]).mean((1, 3, 5))
    return tuple(slice(a, b) for a, b in zip(first, last)), share >= 0.5


def add(name, vessels):
    file = OUT / f'{name}.bin'
    blob = gzip.decompress(file.read_bytes())
    n = 4 + int.from_bytes(blob[:4], 'little')
    meta = json.loads(blob[4:n])
    step, origin, labels = np.array(meta['step']), np.array(meta['origin']), meta['labels']
    cells = unpack(blob[n:], meta).transpose(2, 1, 0).copy()
    # What each label turns into inside an artery or a vein. The arms stay marked as arms.
    turned = {}
    for organ in ('arteries', 'veins'):
        table = np.arange(256, dtype=np.uint8)
        for i, (old, material, arm) in enumerate(list(labels)):
            if old in ROOM and material != 'air':
                new = [organ, 'blood', arm]
                if new not in labels:
                    labels.append(new)
                table[i] = labels.index(new)
        turned[organ] = table
    assert len(labels) <= 256
    before = cells.copy()
    for organ, corners in vessels:
        found = filled(corners, origin, step, meta['size'])
        if found:
            box, blood = found
            cells[box][blood] = turned[organ][cells[box][blood]]
    runs, offsets = pack(cells.transpose(2, 1, 0))
    head = json.dumps({**meta, 'labels': labels, 'offsets': offsets}).encode()
    part = file.with_suffix('.part')
    part.write_bytes(gzip.compress(b''.join([len(head).to_bytes(4, 'little'), head, *runs]), 9, mtime=0))
    part.replace(file)
    print(name, 'new vessel cells', int((cells != before).sum()), 'cm3', round(float((cells != before).sum() * step.prod()), 1), file.stat().st_size // 1024, 'KB')


def main():
    if SEX == 'female':
        _, head, _, points, indices = read('vessels')
        add('tissues', [(organ, points[v:v + n][indices[i:i + m].reshape(-1, 3).astype(int)]) for organ, _, v, n, i, m, *_ in head['parts'] if organ in ('arteries', 'veins')])
        return
    from check_pelvic_vessels import poses
    from pelvic_vessels import pieces
    organs = {name: organ for organ, name, *_ in pieces('vessels')}
    # The scan has a grid for the first and the last shape. The vessels move with him.
    for step, steps, meshes in poses():
        if step in (0, steps - 1):
            add('tissues-erect' if step else 'tissues', [(organs[name], p[f] / 10) for name, (p, f) in meshes.items() if organs[name] in ('arteries', 'veins')])


if __name__ == '__main__':
    main()
