import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

export function Eq({ tex, label }: { tex: string; label: string }) {
  const html = useMemo(() => katex.renderToString(tex, { displayMode: true, throwOnError: true }), [tex]);
  return <div className="eq" role="math" aria-label={label} tabIndex={0} dangerouslySetInnerHTML={{ __html: html }} />;
}

export const M = ({ children }: { children: string }) =>
  <span dangerouslySetInnerHTML={{ __html: katex.renderToString(children, { throwOnError: true }) }} />;

export function Table({ head, rows, text = 0 }: { head: ReactNode[]; rows: ReactNode[][]; text?: number }) {
  return (
    <div className="table-wrap"><table className="data">
      <thead><tr>{head.map((h, i) => <th key={i} className={i <= text ? 'text' : ''}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j} className={j <= text ? 'text' : ''}>{c}</td>))}</tr>)}</tbody>
    </table></div>
  );
}

/** The section being read: the last one whose heading has reached the top part of the window. */
function useReading(ids: readonly string[]) {
  const [reading, setReading] = useState(ids[0]);
  // The last sections are too short to reach the top, so a chosen one counts until the reader scrolls on.
  const chosen = useRef<string | null>(null);
  useEffect(() => {
    const look = () => {
      const passed = ids.filter((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < innerHeight / 4);
      const end = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      setReading(chosen.current ?? (end ? ids[ids.length - 1] : passed[passed.length - 1] ?? ids[0]));
    };
    const free = () => { chosen.current = null; };
    const moves = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;
    addEventListener('scroll', look);
    moves.forEach((m) => addEventListener(m, free, { passive: true }));
    return () => { removeEventListener('scroll', look); moves.forEach((m) => removeEventListener(m, free)); };
  }, [ids]);
  const go = (id: string) => { chosen.current = id; setReading(id); document.getElementById(id)?.scrollIntoView(); };
  return [reading, go] as const;
}

export function MethodsPage({ title, sections, children }: { title: string; sections: readonly (readonly [string, string])[]; children: ReactNode }) {
  const [reading, go] = useReading(useMemo(() => sections.map(([id]) => id), [sections]));
  return (
    <div className="methods page">
      <nav className="toc" aria-label="On this page">
        {sections.map(([id, name]) => <button key={id} type="button" aria-current={reading === id ? 'true' : undefined} onClick={() => go(id)}>{name}</button>)}
      </nav>
      <article className="prose"><h1>{title}</h1>{children}</article>
    </div>
  );
}

export const sci = (x: number) => (x === 0 ? '0' : x.toExponential(1).replace('e', ' × 10^').replace(/\^\+?(-?\d+)/, (_, d: string) => [...d].map((c) => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c])).join('')));
export const order = (x: number | null | undefined) => (x == null ? '–' : x.toFixed(2));
export const signedPercent = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(100 * x).toFixed(2)}%`;
