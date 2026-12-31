import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

const POPUP = { width: 260, /** Between the button and the popup. */ gap: 10, /** Kept free at the edge of the window. */ edge: 10, /** Room it needs above the button. */ room: 170 };

/** A small button that explains the control beside it in a popup, while the pointer or the keyboard is on it. A tap opens it too. */
export function Info({ about, children }: { about: string; children: ReactNode }) {
  const id = useId();
  const host = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<Record<string, string | number> | null>(null);
  const close = () => setPlace(null);
  const open = () => {
    const b = host.current!.querySelector('button')!.getBoundingClientRect();
    const middle = b.left + b.width / 2;
    const width = Math.min(POPUP.width, innerWidth - 2 * POPUP.edge);
    const left = Math.max(POPUP.edge, Math.min(innerWidth - POPUP.edge - width, middle - width / 2));
    // Fixed to the window, so that no scrolling panel cuts it off.
    setPlace({ width, left, '--arrow': `${middle - left}px`, ...(b.top > POPUP.room ? { bottom: innerHeight - b.top + POPUP.gap } : { top: b.bottom + POPUP.gap }) });
  };
  const shown = place !== null;
  useEffect(() => {
    if (!shown) return;
    const outside = (e: Event) => { if (!host.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('pointerdown', outside);
    addEventListener('keydown', key);
    addEventListener('scroll', close, true);
    return () => { removeEventListener('pointerdown', outside); removeEventListener('keydown', key); removeEventListener('scroll', close, true); };
  }, [shown]);
  return (
    <span className="info-host" ref={host} onPointerEnter={(e) => { if (e.pointerType === 'mouse') open(); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') close(); }}>
      <button type="button" className="info" aria-label={`About ${about}`} aria-describedby={shown ? id : undefined} onClick={open} onFocus={open} onBlur={close}>i</button>
      {place && <span role="tooltip" id={id} className={`popup ${'top' in place ? 'under-it' : ''}`} style={place}>{children}</span>}
    </span>
  );
}

export function NumberField(p: {
  label: string; hint?: ReactNode; /** Like a hint, but in a popup. */ info?: ReactNode; /** The usual value, shown when this one differs. */ usual?: number; value: number; min: number; max: number; step: number; onChange: (x: number) => void; disabled?: boolean;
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
        <span><label htmlFor={id}>{p.label}</label>{p.info && <Info about={p.label}>{p.info}</Info>}</span>
        <input
          className="num" type="number" aria-label={`${p.label}, exact value`} disabled={p.disabled}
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
      {p.usual !== undefined && p.usual !== p.value && <p className="hint changed">Normally {p.usual}</p>}
    </div>
  );
}

export function Segmented<T extends string>(p: {
  label: string; /** Writes the label in front, for a choice that is not clear without it. */ named?: boolean; value: T; /** Each is a value, its name and, if it has one, a symbol. */ options: readonly (readonly [T, string, string?])[]; onChange: (v: T) => void;
}) {
  const name = useId();
  const choice = (
    <fieldset className="segmented">
      <legend className="sr">{p.label}</legend>
      {p.options.map(([v, text, symbol]) => (
        <label key={v}>
          <input type="radio" name={name} checked={p.value === v} onChange={() => p.onChange(v)} />
          <span>{symbol && <i aria-hidden="true">{symbol}</i>}{text}</span>
        </label>
      ))}
    </fieldset>
  );
  return p.named ? <div className="named"><span aria-hidden="true">{p.label}</span>{choice}</div> : choice;
}

export function Check({ label, checked, onChange, info, usual }: { label: string; checked: boolean; onChange: (v: boolean) => void; info?: ReactNode; usual?: boolean }) {
  const box = <label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
  if (!info) return box;
  return (
    <div className="option">
      {box}<Info about={label}>{info}</Info>
      {usual !== undefined && usual !== checked && <p className="hint changed">Normally {usual ? 'on' : 'off'}</p>}
    </div>
  );
}

export function PresetList<T extends string>({ items, value, onPick }: {
  items: readonly { id: T; name: string; note?: string }[]; value: T | null; onPick: (id: T) => void;
}) {
  const note = items.find((p) => p.id === value)?.note;
  return (
    <>
    <ul className="presets">
      {items.map((p) => (
        <li key={p.id}>
          <button type="button" aria-pressed={value === p.id} onClick={() => onPick(p.id)}>
            {p.name}
          </button>
        </li>
      ))}
    </ul>
    {note && <p className="hint">{note}</p>}
    </>
  );
}

/** Goes under the settings: a preset is nothing new, it only fills them in. */
export function Presets<T extends string>(p: Parameters<typeof PresetList<T>>[0]) {
  return (
    <section className="choices shortcuts">
      <h2>Presets</h2>
      <p className="hint">Shortcuts. Each one only sets the sliders and switches above for you.</p>
      <PresetList {...p} />
    </section>
  );
}

/** Each item is a name, a value, its unit, and a value to compare it with. */
export function Readouts({ items }: { items: readonly (readonly [string, string, string?, string?])[] }) {
  return <dl className="readouts">{items.map(([k, v, unit, other]) => <div key={k}><dt>{k}</dt><dd>{v}{unit && <small> {unit}</small>}{other && <small className="other"> {other}</small>}</dd></div>)}</dl>;
}
