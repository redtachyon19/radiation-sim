import { structureName } from '../rendering/PlaneView.tsx';
import type { Goal } from '../model/goals.ts';

const FIX: Record<string, string> = { cover: 'Widen the margin or add a beam.', hot: 'Spread the dose over more beams.' };

export function Goals({ goals, colors }: { goals: Goal[]; colors: Record<string, string> }) {
  return (
    <ul className="goals">
      {goals.map((g) => (
        <li key={g.id} className={g.met ? 'met' : 'unmet'}>
          <svg viewBox="0 0 20 20" width="20" height="20" role="img" aria-label={g.met ? 'Met' : 'Not met'}>
            <circle cx="10" cy="10" r="9" />{g.met ? <path d="M5.8 10.4l2.9 2.9 5.6-6.2" /> : <path d="M6.7 6.7l6.6 6.6M13.3 6.7l-6.6 6.6" />}
          </svg>
          <div>
            <b>{g.organ && <i style={{ background: colors[g.organ] }} />}{g.organ ? structureName(g.organ) : 'Healthy tissue'}</b>
            <p>{g.text}</p>
            {!g.met && <p className="why">{g.why} {FIX[g.id] ?? 'Turn the beams away from it, or weaken the ones that hit it.'}</p>}
          </div>
          <span className="figure">{g.value.toFixed(g.unit === '%' ? 0 : 1)} <small>{g.unit}</small></span>
        </li>
      ))}
    </ul>
  );
}
