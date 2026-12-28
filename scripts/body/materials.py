import json
from pathlib import Path

import numpy as np
import xcom
from star import ProtonMaterials, ProtonSTARCalculator, electron

ROOT = Path(__file__).resolve().parents[2]
Z = dict(H=1, C=6, N=7, O=8, Na=11, Mg=12, Al=13, P=15, S=16, Cl=17, Ar=18, K=19, Ca=20, Ti=22, Fe=26, W=74)
A = dict(H=1.008, C=12.011, N=14.007, O=15.999, Na=22.990, Mg=24.305, Al=26.982, P=30.974, S=32.06, Cl=35.45,
         Ar=39.948, K=39.098, Ca=40.078, Ti=47.867, Fe=55.845, W=183.84)
I_EV = dict(H=19.2, C=81, N=82, O=106, Na=168.4, Mg=176.3, Al=187.6, P=195.5, S=203.4, Cl=180, Ar=188, K=214.7,
            Ca=215.8, Ti=263.3, Fe=323.2)

TISSUES = {
    'air': (0.001205, dict(C=0.000124, N=0.755268, O=0.231781, Ar=0.012827)),
    'lung': (0.26, dict(H=0.103, C=0.105, N=0.031, O=0.749, Na=0.002, P=0.002, S=0.003, Cl=0.003, K=0.002)),
    'fat': (0.95, dict(H=0.114, C=0.598, N=0.007, O=0.278, Na=0.001, S=0.001, Cl=0.001)),
    'water': (1.0, dict(H=0.111894, O=0.888106)),
    'soft': (1.03, dict(H=0.105, C=0.256, N=0.027, O=0.602, Na=0.001, P=0.002, S=0.003, Cl=0.002, K=0.002)),
    'muscle': (1.05, dict(H=0.102, C=0.143, N=0.034, O=0.710, Na=0.001, P=0.002, S=0.003, Cl=0.001, K=0.004)),
    'brain': (1.04, dict(H=0.107, C=0.145, N=0.022, O=0.712, Na=0.002, P=0.004, S=0.002, Cl=0.003, K=0.003)),
    'blood': (1.06, dict(H=0.102, C=0.110, N=0.033, O=0.745, Na=0.001, P=0.001, S=0.002, Cl=0.003, K=0.002, Fe=0.001)),
    'liver': (1.06, dict(H=0.102, C=0.139, N=0.030, O=0.716, Na=0.002, P=0.003, S=0.003, Cl=0.002, K=0.003)),
    'cartilage': (1.10, dict(H=0.096, C=0.099, N=0.022, O=0.744, Na=0.005, P=0.022, S=0.009, Cl=0.003)),
    'spongiosa': (1.18, dict(H=0.085, C=0.404, N=0.028, O=0.367, Na=0.001, Mg=0.001, P=0.034, S=0.002, Cl=0.002, K=0.001, Ca=0.074, Fe=0.001)),
    'bone': (1.92, dict(H=0.034, C=0.155, N=0.042, O=0.435, Na=0.001, Mg=0.002, P=0.103, S=0.003, Ca=0.225)),
    'titanium': (4.506, dict(Ti=1.0)),
    'skin': (1.09, dict(H=0.100, C=0.204, N=0.042, O=0.645, Na=0.002, P=0.001, S=0.002, Cl=0.003, K=0.001)),
    'marrow': (0.98, dict(H=0.115, C=0.644, N=0.007, O=0.231, Na=0.001, S=0.001, Cl=0.001)),
}
FILTERS = {'aluminium': (2.699, 'Al'), 'tungsten': (19.3, 'W')}

ct_kev = np.arange(15, 151, 1.0)
mv_mev = np.geomspace(0.01, 10, 121)
proton_mev = np.geomspace(1, 250, 121)


def sig(values, digits=5):
    return [float(f'{v:.{digits}g}') for v in np.asarray(values)]


def mass_coefficients(symbol, ev):
    data = xcom.calculate_cross_section(Z[symbol], np.asarray(ev))
    scale = 6.02214076e23 / A[symbol] * 1e-24
    photo = data['photoelectric'] * scale
    pair = (data['pair_atom'] + data['pair_electron']) * scale
    compton = data['incoherent'] * scale
    return photo, compton, pair, data['coherent'] * scale


def mixture(parts, ev):
    total = sum(parts.values())
    out = [np.zeros(len(ev)) for _ in range(4)]
    for symbol, w in parts.items():
        for k, c in enumerate(mass_coefficients(symbol, ev)):
            out[k] += w / total * c
    return out


materials = {}
for name, (density, parts) in TISSUES.items():
    total = sum(parts.values())
    z_over_a = sum(w / total * Z[s] / A[s] for s, w in parts.items())
    log_i = sum(w / total * Z[s] / A[s] * np.log(I_EV[s]) for s, w in parts.items()) / z_over_a
    radiation = sum(w / total * Z[s] * (Z[s] + 1) * np.log(287 / Z[s] ** 0.5) / (716.4 * A[s]) for s, w in parts.items())
    photo, compton, pair, coherent = mixture(parts, ct_kev * 1e3)
    mphoto, mcompton, mpair, _ = mixture(parts, mv_mev * 1e6)
    materials[name] = dict(
        density=density,
        electronsPerGram=float(f'{z_over_a:.6g}'),
        excitationEv=float(f'{np.exp(log_i):.4g}') if name != 'water' else 75.0,
        radiationLength=float(f'{1 / radiation:.5g}'),
        kv=sig(photo + compton + pair + coherent),
        photo=sig(mphoto),
        compton=sig(mcompton),
        pair=sig(mpair),
    )

estar = electron.calculate_stopping_power(electron.PredefinedMaterials.WATER_LIQUID, energy=mv_mev)
filters = {}
for name, (density, symbol) in FILTERS.items():
    filters[name] = dict(density=density, kv=sig(sum(mass_coefficients(symbol, ct_kev * 1e3))))

out = dict(
    source='NIST XCOM and ESTAR through the nist-calculators package; tissue compositions from ICRU 44 and ICRU 46',
    kev=ct_kev.tolist(), mev=sig(mv_mev), materials=materials, filters=filters,
    electronStoppingWater=sig(estar['stopping_power_total']),
)
(ROOT / 'src/body/model/materials.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')

calc = ProtonSTARCalculator(ProtonMaterials.WATER_LIQUID)
ref = dict(
    source='NIST PSTAR, liquid water', mev=sig(proton_mev),
    stopping=sig(calc.calculate_total_stopping_powers(proton_mev)),
    range=sig(calc.calculate_csda_ranges(proton_mev)),
)
(ROOT / 'tests/therapy/fixtures').mkdir(parents=True, exist_ok=True)
(ROOT / 'tests/therapy/fixtures/pstar_water.json').write_text(json.dumps(ref, separators=(',', ':')) + '\n')
water = materials['water']
print('water 60 keV', water['kv'][45], 'NIST 0.2059')
i = int(np.argmin(abs(mv_mev - 1)))
print('water 1 MeV', mv_mev[i], water['photo'][i] + water['compton'][i] + water['pair'][i], 'NIST 0.0707')
print('bone 60 keV', materials['bone']['kv'][45], 'NIST 0.3148; X0 water', water['radiationLength'])
print('proton range 150', np.interp(150, proton_mev, ref['range']), 'NIST 15.77')
