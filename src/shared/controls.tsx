import { useEffect, useId, useState, type ReactNode } from 'react';

export function NumberField(p: {
  label: ReactNode; hint?: ReactNode; value: number; min: number; max: number; step: number; onChange: (x: number) => void; disabled?: boolean;
}) {
  const id = useId();
  const digits = Math.max(0, -Math.floor(Math.log10(p.step) + 1e-9));
  const [text, setText] = useState(p.value.toFixed(digits));
  useEffect(() => setText(String(+p.value.toFixed(digits + 1))), [p.value, digits]);
  const x = Number(text);
  const invalid = text.trim() === '' || !Number.isFinite(x) || x < p.min || x > p.max;
  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={id}>{p.label}</label>
        <input
          className="num" type="number" aria-label={typeof p.label === 'string' ? `${p.label}, exact value` : 'exact value'} disabled={p.disabled}
          min={p.min} max={p.max} step="any" value={text} aria-invalid={invalid}
          onChange={(e) => {
            setText(e.target.value);
            const y = Number(e.target.value);
            if (e.target.value.trim() !== '' && y >= p.min && y <= p.max) p.onChange(y);
          }}
          onBlur={() => invalid && setText(String(p.value))}
        />
      </div>
      <input id={id} type="range" min={p.min} max={p.max} step={p.step} value={p.value} disabled={p.disabled}
        style={{ '--f': `${((p.value - p.min) / (p.max - p.min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => p.onChange(Number(e.target.value))} />
      {invalid ? <p className="hint bad">Enter a value from {p.min} to {p.max}.</p> : p.hint && <p className="hint">{p.hint}</p>}
    </div>
  );
}

export function Segmented<T extends string>(p: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="segmented">
      <legend className="sr">{p.label}</legend>
      {p.options.map(([v, text]) => (
        <label key={v}>
          <input type="radio" name={name} checked={p.value === v} onChange={() => p.onChange(v)} />
          <span>{text}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
}

export function PresetList<T extends string>({ items, value, onPick }: {
  items: readonly { id: T; name: string; note: string }[]; value: T | null; onPick: (id: T) => void;
}) {
  return (
    <ul className="presets">
      {items.map((p) => (
        <li key={p.id}>
          <button type="button" aria-pressed={value === p.id} onClick={() => onPick(p.id)}>
            <span><b>{p.name}</b>{value === p.id && <small>{p.note}</small>}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Readouts({ items }: { items: readonly (readonly [string, string, string?])[] }) {
  return <dl className="readouts">{items.map(([k, v, unit]) => <div key={k}><dt>{k}</dt><dd>{v}{unit && <small> {unit}</small>}</dd></div>)}</dl>;
}
