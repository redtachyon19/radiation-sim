import csv
import os
import re
from pathlib import Path

import numpy as np

SOURCE = Path(os.environ.get('BODYPARTS3D', Path(__file__).resolve().parents[2] / '.cache/BodyParts3D-main')) / 'assets/BodyParts3D_data'
CACHE = Path(__file__).resolve().parents[2] / '.cache/body'
CACHE.mkdir(parents=True, exist_ok=True)

RULES = [
    ('skin', r'^skin$|^ear$|^labial part'),
    ('hair', r'head hairs|eyebrows'),
    ('omit', r'pubic hairs|foramen$|fossa$|sternothyroid duct'),
    ('eyes', r'eyeball|optic (nerve|chiasm|tract)'),
    ('tendons', r'tendon$|retinaculum|aponeurosis|iliotibial|interosseous membrane|plantar ligament|linea alba|inguinal ligament|tendinous arch'),
    ('muscle', r'sternothyroid|spinalis|extensor carpi|trapezius|lumbrical|interosse(i|ous of)|interspinales|intertransversarii|levatores|scalen|subscapularis|levator scapulae|digiti|digitorum|hallucis|pollicis|nasalis|hyoid$|zygomaticus'),
    ('heart', r'papillary muscle'),
    ('veins', r'cardiac veins|veins of left ventricle'),
    ('ventricles', r'(lateral|third|fourth) ventricle$|cerebral aqueduct|choroid plexus|central canal'),
    ('brainstem', r'midbrain|medulla oblongata|^pons$|colliculus'),
    ('teeth', r'tooth$'),
    ('skull', r'hyoid bone|frontal bone|occipital bone|sphenoid|temporal bone|ethmoid|mandible|parietal bone|zygomatic|lacrimal|nasal|maxilla|palatine bone|vomer'),
    ('gums', r'gingiva'),
    ('larynx', r'thyroid cartilage'),
    ('discs', r'intervertebral disk'),
    ('cartilage', r'costal cartilage'),
    ('spine', r'vertebra$|^atlas$|^axis$|sacrum|coccyx'),
    ('ribs', r'\brib$|sternum|manubrium|xiphoid|clavicle|scapula'),
    ('pelvis', r'hip bone'),
    ('femurs', r'femur'),
    ('legs', r'tibia$|fibula$|talus|patella|calcaneus|foot$|metatarsal|cuneiform|cuboid|toe$'),
    ('arms', r'humerus|radius$|ulna$|finger$|thumb$|metacarpal|trapezoid|trapezium|scaphoid|lunate|triquetral|pisiform|capitate|hamate'),
    ('lungs', r'lobe of (right |left )?lung'),
    ('trachea', r'trachea'),
    ('bronchi', r'bronchus'),
    ('heart', r'wall of heart|valve$'),
    ('prostate', r'^prostate'),
    ('testes', r'testis|epididymis'),
    ('reproductive', r'penis|seminal vesicle|deferent'),
    ('urethra', r'urethra'),
    ('bladder', r'urinary bladder'),
    ('kidneys', r'kidney$'),
    ('ureters', r'ureter$'),
    ('glands', r'adrenal gland|pituitary|pineal|thymus'),
    ('gallbladder', r'gallbladder'),
    ('liver', r'^liver'),
    ('spleen', r'^spleen$'),
    ('pancreas', r'pancrea'),
    ('stomach', r'^stomach'),
    ('rectum', r'^rectum'),
    ('esophagus', r'^esophagus'),
    ('bowel', r'colon|jejunum|ileum|duodenum|appendix|taenia'),
    ('arteries', r'arter|aort'),
    ('veins', r'vein|vena cava|coronary sinus'),
]
BRAIN = r'gyr|precuneus|thalamus|hippocampus|nucleus|putamen|pallidus|capsule|fornix|stria|occipital lobe|insula|geniculate|brachium|mammillary|callosum|commissure|lamina|white matter|cerebell|amygdala|pellucidum|habenula|tuber|peduncle'


def names():
    found = {}
    for line in open(SOURCE / 'parts_list_e.txt', encoding='utf8'):
        cells = line.rstrip('\n').split('\t')
        if len(cells) > 1:
            found[cells[0]] = cells[1]
    for row in csv.reader(open(SOURCE / 'composite_parts.txt', encoding='utf8'), delimiter='\t'):
        found.setdefault(row[2], row[3])
    labels = {'FMA' + r['FMAID']: r for r in csv.DictReader(open(SOURCE / 'FMA.csv', encoding='utf8', errors='replace'))}
    return found, labels


def classify(name, ancestry):
    for kind, pattern in RULES:
        if re.search(pattern, name):
            return kind
    if re.search(BRAIN, name):
        return 'brain'
    if re.search(r'muscle|musculus|diaphragm|fascicul', f'{name} {ancestry}'):
        return 'muscle'
    raise ValueError(f'{name} has no structure')


def load_parts():
    found, labels = names()
    parts = []
    for file in sorted((SOURCE / 'stl').glob('*.stl')):
        key = re.sub(r'[a-z]+$', '', file.stem)
        name = (found.get(key) or labels.get(key, {}).get('Preferred_Label', key)).lower()
        ancestry, at = [], key
        while at in labels and len(ancestry) < 30:
            at = 'FMA' + labels[at]['Parent_FMAID']
            ancestry.append(labels.get(at, {}).get('Preferred_Label', '').lower())
        parts.append((file, name, classify(name, ' '.join(ancestry))))
    return parts


def triangles(file):
    record = np.dtype([('normal', '<f4', 3), ('corner', '<f4', (3, 3)), ('flags', '<u2')])
    return np.fromfile(file, record, offset=84)['corner'].copy()


def weld(corners):
    points, index = np.unique(np.round(corners.reshape(-1, 3), 3), axis=0, return_inverse=True)
    faces = index.reshape(-1, 3)
    keep = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 2] != faces[:, 0])
    return points.astype(np.float64), faces[keep]
