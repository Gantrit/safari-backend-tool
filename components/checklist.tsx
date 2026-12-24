'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { Lang } from '@/lib/i18n';
import { shiftDict } from '@/lib/i18n-shift';
import { SECTIONS, type Audience, type ChecklistItem, type Entry, type Section } from '@/lib/checklists';
import { LocalTime } from '@/components/local-time';

async function post(body: Record<string, unknown>) {
  const res = await fetch('/api/checklists', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
}

/** Ein Punkt: Haken springt sofort um und geht zurück, wenn das Speichern scheitert. */
export function CheckRow({ entry, day, disabled, who, lang }: { entry: Entry; day: string; disabled: boolean; who: string | null; lang: Lang }) {
  const C = shiftDict(lang).check;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [local, setLocal] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const checked = local ?? !!entry.done;

  function toggle(done: boolean) {
    setLocal(done);
    setFailed(false);
    start(async () => {
      try {
        await post({ action: 'mark', item: entry.itemId, section: entry.section, subject: entry.subject, day, done });
        router.refresh();
      } catch {
        setLocal(!done);
        setFailed(true);
      }
    });
  }

  return <li data-done={checked ? '1' : '0'}>
    <label className="check">
      <input type="checkbox" checked={checked} disabled={disabled || pending} onChange={e => toggle(e.target.checked)} />
      <span>{entry.title}{entry.subjectName && <strong> · {entry.subjectName}</strong>}</span>
    </label>
    {checked && entry.done && <span className="muted small">{who && `${C.doneBy(who)} · `}<LocalTime iso={entry.done.at} lang={lang} /></span>}
    {failed && <span className="small danger-text" role="alert">{C.failed}</span>}
  </li>;
}

type Draft = { id: string | null; title: string; title_de: string; sections: Section[]; per_chatter: boolean; sort: number };

/** Liste pflegen (nur Admin): Punkte anlegen, ändern, aus- und einblenden. */
export function ChecklistEditor({ items, audience, lang }: { items: ChecklistItem[]; audience: Audience; lang: Lang }) {
  const D = shiftDict(lang).check;
  const E = D.edit;
  const router = useRouter();
  const nextSort = Math.max(0, ...items.map(i => i.sort)) + 10;
  const blank: Draft = { id: null, title: '', title_de: '', sections: ['start', 'mid', 'end'], per_chatter: false, sort: nextSort };
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(body: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      await post(body);
      setDraft(null);
      router.refresh();
    } catch (err) {
      const m = err instanceof Error ? err.message : 'Error';
      setError(m === 'invalid' ? E.invalid : m);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <p className="muted small">{E.hint}</p>
    <ul className="check-edit">{items.map(i => <li key={i.id} className={i.active ? undefined : 'archived'} data-item={i.id}>
      <div><strong>{i.title}</strong>{i.title_de && <span className="muted small"> · {i.title_de}</span>}
        <div className="muted small">{i.sections.map(s => D.sections[s]).join(', ')}{i.per_chatter && ` · ${E.perChatter}`}{!i.active && ` · ${E.hidden}`}</div></div>
      <div className="row">
        <button type="button" className="link-btn small" disabled={busy} onClick={() => setDraft({ id: i.id, title: i.title, title_de: i.title_de ?? '', sections: i.sections, per_chatter: i.per_chatter, sort: i.sort })}>{E.change}</button>
        <button type="button" className="link-btn small" disabled={busy} onClick={() => run({ action: 'item-active', id: i.id, active: !i.active })}>{i.active ? E.hide : E.show}</button>
      </div>
    </li>)}</ul>
    {draft ? <form className="roster-form" aria-label={draft.id ? E.change : E.add} onSubmit={e => { e.preventDefault(); run({ action: 'item-save', audience, ...draft, id: draft.id ?? undefined }); }}>
      <div className="form-grid">
        <label>{E.itemTitle}<input value={draft.title} maxLength={200} required onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
        <label>{E.titleDe}<input value={draft.title_de} maxLength={200} onChange={e => setDraft({ ...draft, title_de: e.target.value })} /></label>
        <label>{E.sort}<input type="number" min={0} max={10000} value={draft.sort} onChange={e => setDraft({ ...draft, sort: Number(e.target.value) })} /></label>
      </div>
      <fieldset className="accounts"><legend>{E.sections}</legend>
        {SECTIONS.map(s => <label key={s} className="check"><input type="checkbox" checked={draft.sections.includes(s)}
          onChange={e => setDraft({ ...draft, sections: e.target.checked ? [...draft.sections, s] : draft.sections.filter(x => x !== s) })} /> {D.sections[s]}</label>)}
      </fieldset>
      {audience === 'manager' && <label className="check"><input type="checkbox" checked={draft.per_chatter} onChange={e => setDraft({ ...draft, per_chatter: e.target.checked })} /> {E.perChatter}</label>}
      <div className="row">
        <button className="btn primary small" disabled={busy}>{busy ? E.saving : E.save}</button>
        <button type="button" className="link-btn small" onClick={() => { setDraft(null); setError(''); }}>{E.cancel}</button>
      </div>
    </form> : <button type="button" className="btn small" onClick={() => setDraft(blank)}>{E.add}</button>}
    {error && <p className="small danger-text" role="alert">{error}</p>}
  </>;
}
