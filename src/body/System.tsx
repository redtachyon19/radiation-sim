import { useState } from 'react';
import type { Sex } from './model/anatomy.ts';
import { ORGANS, SYSTEMS, belongsTo, type OrganId } from './model/organs.ts';

export const systemsOf = (sex: Sex) => SYSTEMS.map(([title, parts]) => [title, parts.filter((id) => belongsTo(id, sex))] as const).filter(([, ids]) => ids.length > 0);

export function System({ title, ids, visible, toggle }: { title: string; ids: readonly OrganId[]; visible: ReadonlySet<OrganId>; toggle: (ids: readonly OrganId[], on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const count = ids.filter((id) => visible.has(id)).length;
  return (
    <section>
      <div className="system-head">
        <input type="checkbox" aria-label={`Show ${title}`} checked={count === ids.length} ref={(el) => { if (el) el.indeterminate = count > 0 && count < ids.length; }} onChange={() => toggle(ids, count < ids.length)} />
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{title}</button>
      </div>
      {open && <ul>{ids.map((id) => <li key={id}><label><input type="checkbox" checked={visible.has(id)} onChange={(e) => toggle([id], e.target.checked)} />{ORGANS[id].name}</label></li>)}</ul>}
    </section>
  );
}
