import type { OrganId } from '../../body/model/organs.ts';

type Rule = { of: 'mean'; most: number } | { of: 'high'; most: number } | Share;
type Share = { of: 'percent' | 'cc'; above: number; most: number };

interface Limit { rules: Rule[]; harm: string; whole?: number }

const share = (above: number, most: number): Share => ({ of: 'percent', above, most });

export const LIMITS: Partial<Record<OrganId, Limit>> = {
  cord: { rules: [{ of: 'high', most: 50 }], harm: 'paralysis' },
  brainstem: { rules: [{ of: 'high', most: 54 }], harm: 'nerve damage, such as trouble swallowing or walking' },
  brain: { rules: [{ of: 'high', most: 60 }], harm: 'death of healthy brain tissue' },
  eyes: { rules: [{ of: 'high', most: 45 }], harm: 'loss of vision' },
  lungs: { rules: [{ of: 'mean', most: 20 }, share(20, 30)], harm: 'lung inflammation, with a cough and trouble breathing', whole: 2551 },
  heart: { rules: [{ of: 'mean', most: 26 }, share(25, 10)], harm: 'heart disease years later', whole: 477 },
  esophagus: { rules: [{ of: 'mean', most: 34 }], harm: 'painful swallowing', whole: 27 },
  ribs: { rules: [{ of: 'high', most: 50 }], harm: 'a broken rib' },
  rectum: { rules: [share(50, 50), share(60, 35), share(65, 25), share(70, 20), share(75, 15)], harm: 'bleeding from the rectum' },
  bladder: { rules: [share(65, 50), share(70, 35), share(75, 25), share(80, 15)], harm: 'bleeding and painful urination' },
  bowel: { rules: [{ of: 'cc', above: 45, most: 195 }], harm: 'severe diarrhea or a blocked bowel' },
  femurs: { rules: [{ of: 'high', most: 52 }], harm: 'a dying or broken hip bone' },
  ovaries: { rules: [{ of: 'mean', most: 4 }], harm: 'infertility and early menopause' },
  testes: { rules: [{ of: 'mean', most: 2 }], harm: 'lasting infertility' },
};

export type Verdict = 'safe' | 'close' | 'over';
export const CLOSE = 0.8;

export interface LimitCheck { verdict: Verdict; used: number; said: string; harm: string }

export function checkLimit(id: OrganId, sorted: Float32Array, high: number, cellCc: number): LimitCheck | null {
  const limit = LIMITS[id];
  const n = sorted.length;
  if (!limit || !n) return null;
  const all = Math.max(n, (limit.whole ?? 0) / cellCc);
  const checks = limit.rules.map((r) => {
    if (r.of === 'high') return { used: high / r.most, said: `Highest 2% gets ${high.toFixed(1)} Gy, and the limit is ${r.most} Gy.` };
    if (r.of === 'mean') {
      const mean = sorted.reduce((sum, v) => sum + v, 0) / all;
      return { used: mean / r.most, said: `The ${limit.whole ? 'whole organ' : 'organ'} gets ${mean.toFixed(1)} Gy on average, and the limit is ${r.most} Gy.` };
    }
    const first = sorted.findIndex((v) => v >= r.above);
    const count = first < 0 ? 0 : n - first;
    const [value, unit] = r.of === 'cc' ? [count * cellCc, ' cm³'] : [(100 * count) / all, '%'];
    return { used: value / r.most, said: `${value.toFixed(0)}${unit} gets ${r.above} Gy or more, and the limit is ${r.most}${unit}.` };
  });
  const worst = checks.reduce((a, b) => (b.used > a.used ? b : a));
  return { ...worst, verdict: worst.used > 1 ? 'over' : worst.used >= CLOSE ? 'close' : 'safe', harm: limit.harm };
}

export type Coverage = 'full' | 'edge' | 'low' | 'high';
export const coverage = ({ low, mean }: { low: number; mean: number }, prescription: number): Coverage =>
  (mean > 1.07 * prescription ? 'high' : low >= 0.9 * prescription ? 'full' : low >= 0.8 * prescription ? 'edge' : 'low');
