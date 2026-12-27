'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Lang } from '@/lib/i18n';
import { workDict } from '@/lib/i18n-work';
import { KINDS, SLOT_STATUSES, TIMES, parseSheetPaste, type Kind, type SlotStatus, type TimeOfDay, type WeekStatus } from '@/lib/mass-plan';

async function post(body: Record<string, unknown>) {
  const res = await fetch('/api/mass-plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data as Record<string, unknown>;
}

export type SlotView = {
  id: string | null; day: string; slot: number; kind: Kind; text: string; instruction: string; duration: string | null;
  time_of_day: TimeOfDay | null; price: number | null; status: SlotStatus; link: { acc: number; id: string; auto: boolean } | null;
  stats: string | null;
};
export type SentOption = { acc: number; id: string; label: string };

/** Eine Zelle im Wochenplan: Anzeige und Bearbeiten (Typ, Text, Instruction, Länge, Tageszeit, Preis, Status, OM-Verknüpfung). */
export function SlotCell({ creator, slot, options, lang }: { creator: string; slot: SlotView; options: SentOption[]; lang: Lang }) {
  const P = workDict(lang).plan;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [error, setError] = useState('');
  const [v, setV] = useState({
    kind: slot.kind, text: slot.text, instruction: slot.instruction, duration: slot.duration ?? '', time_of_day: slot.time_of_day ?? '',
    price: slot.price == null ? '' : String(slot.price), status: slot.status,
    link: slot.link && !slot.link.auto ? `${slot.link.acc}|${slot.link.id}` : '',
  });
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV(x => ({ ...x, [k]: val }));
  const empty = !slot.id;

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try { await fn(); setOpen(false); router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : 'Error'); } finally { setBusy(false); }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    await run(async () => {
      await post({ action: 'save', creator, day: slot.day, slot: slot.slot, kind: v.kind, text: v.text, instruction: v.instruction, duration: v.duration, time_of_day: v.time_of_day || null, price: v.price, status: v.status });
      const had = slot.link && !slot.link.auto ? `${slot.link.acc}|${slot.link.id}` : '';
      if (v.link !== had) {
        // Nach dem Speichern hat ein neuer Slot erst eine id: Seite liefert sie beim nächsten Laden; Verknüpfen braucht sie hier.
        const id = slot.id ?? null;
        if (id) {
          const [acc, mass] = v.link ? v.link.split('|') : [null, null];
          await post({ action: 'link', id, om_account_id: acc ? Number(acc) : null, om_mass_id: mass });
        }
      }
    });
  }

  if (!open) {
    return <div className={`mm-slot${empty ? ' empty' : ''}`} data-status={slot.status} data-kind={empty ? undefined : slot.kind}>
      {empty ? <button type="button" className="link-btn small" onClick={() => setOpen(true)} aria-label={`${P.add} ${slot.day} ${P.slot(slot.slot)}`}>{P.add}</button> : <>
        <div className="mm-meta">
          <span className={`pill small kind-${slot.kind}`} title={P.kindHints[slot.kind]}>{P.kinds[slot.kind]}</span>
          {slot.time_of_day && <span className="muted small">{P.times[slot.time_of_day]}</span>}
          {slot.duration && <span className="muted small">{slot.duration}</span>}
          {slot.price != null && slot.price > 0 && <span className="small"><strong>${slot.price}</strong></span>}
        </div>
        {slot.text ? <p className="mm-text">{slot.text}</p> : <p className="mm-text muted">—</p>}
        {slot.instruction && <p className="mm-instr muted small pre">{slot.instruction}</p>}
        <div className="mm-foot">
          <span className={`pill small st-${slot.link ? 'sent' : slot.status}`}>{P.statuses[slot.link ? 'sent' : slot.status]}</span>
          {slot.link && <span className="muted small" title={slot.link.auto ? P.noLink : undefined}>{slot.link.auto ? P.autoLink : P.manualLink}</span>}
          <button type="button" className="link-btn small" onClick={() => setOpen(true)}>{P.edit}</button>
        </div>
        {slot.stats && <p className="mm-stats small" data-testid="mm-stats">{slot.stats}</p>}
      </>}
    </div>;
  }

  return <form className="mm-slot editing" onSubmit={save} aria-label={`${slot.day} ${P.slot(slot.slot)}`}>
    <label>{P.fields.kind}<select value={v.kind} onChange={e => set('kind', e.target.value as Kind)}>
      {KINDS.map(k => <option key={k} value={k}>{P.kinds[k]}</option>)}</select></label>
    <label>{P.fields.text}<textarea rows={2} value={v.text} onChange={e => set('text', e.target.value)} placeholder={P.ph.text} maxLength={2000} /></label>
    <label>{P.fields.instruction}<textarea rows={3} value={v.instruction} onChange={e => set('instruction', e.target.value)} placeholder={P.ph.instruction} maxLength={4000} /></label>
    <div className="row">
      <label>{P.fields.duration}<input value={v.duration} onChange={e => set('duration', e.target.value)} placeholder={P.ph.duration} maxLength={40} size={8} /></label>
      <label>{P.fields.time}<select value={v.time_of_day} onChange={e => set('time_of_day', e.target.value as TimeOfDay | '')}>
        <option value="">{P.noTime}</option>{TIMES.map(x => <option key={x} value={x}>{P.times[x]}</option>)}</select></label>
      <label>{P.fields.price}<input type="number" min={0} max={1000} step="0.01" value={v.price} onChange={e => set('price', e.target.value)} size={6} /></label>
    </div>
    <label>{P.fields.status}<select value={v.status} onChange={e => set('status', e.target.value as SlotStatus)}>
      {SLOT_STATUSES.map(s => <option key={s} value={s}>{P.statuses[s]}</option>)}</select></label>
    {slot.id && options.length > 0 && <label>{P.fields.link}<select value={v.link} onChange={e => set('link', e.target.value)}>
      <option value="">{P.noLink}</option>
      {options.map(o => <option key={`${o.acc}|${o.id}`} value={`${o.acc}|${o.id}`}>{o.label}</option>)}</select></label>}
    <div className="row">
      <button className="btn primary small" disabled={busy}>{busy ? P.saving : P.save}</button>
      <button type="button" className="link-btn small" onClick={() => { setOpen(false); setConfirmDel(false); }}>{P.cancel}</button>
      {slot.id && <button type="button" className="link-btn small danger-text" disabled={busy} onBlur={() => setConfirmDel(false)}
        onClick={() => { if (!confirmDel) { setConfirmDel(true); return; } run(() => post({ action: 'delete', id: slot.id })); }}>{confirmDel ? P.confirmDel : P.del}</button>}
    </div>
    {error && <p className="small danger-text" role="alert">{error}</p>}
  </form>;
}

/** Freigabe der Woche: einreichen, freigeben (Admin), Änderungen anfordern (Admin), zurück zum Entwurf. */
export function WeekActions({ creator, monday, status, isAdmin, lang }: { creator: string; monday: string; status: WeekStatus; isAdmin: boolean; lang: Lang }) {
  const P = workDict(lang).plan;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [comment, setComment] = useState('');
  const [asking, setAsking] = useState(false);

  async function op(name: string) {
    setBusy(true);
    setError('');
    try { await post({ action: 'week', creator, monday, op: name, comment }); setAsking(false); setComment(''); router.refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Error'); }
    finally { setBusy(false); }
  }

  return <div className="week-actions">
    {(status === 'draft' || status === 'changes') && <button type="button" className="btn primary small" disabled={busy} onClick={() => op('submit')}>{P.actions.submit}</button>}
    {isAdmin && status !== 'approved' && <button type="button" className="btn primary small" disabled={busy} onClick={() => op('approve')}>{P.actions.approve}</button>}
    {isAdmin && status !== 'changes' && !asking && <button type="button" className="btn small" disabled={busy} onClick={() => setAsking(true)}>{P.actions.changes}</button>}
    {status !== 'draft' && (isAdmin || status === 'submitted') && <button type="button" className="link-btn small" disabled={busy} onClick={() => op('reopen')}>{P.actions.reopen}</button>}
    {asking && <form className="row" onSubmit={e => { e.preventDefault(); op('changes'); }}>
      <input value={comment} onChange={e => setComment(e.target.value)} placeholder={P.actions.comment} aria-label={P.actions.comment} maxLength={1000} size={40} />
      <button className="btn small" disabled={busy}>{P.actions.changes}</button>
      <button type="button" className="link-btn small" onClick={() => setAsking(false)}>{P.cancel}</button>
    </form>}
    {error && <span className="small danger-text" role="alert">{error}</span>}
  </div>;
}

/** Import aus Google Sheets per Kopieren/Einfügen, mit Vorschau. */
export function ImportBox({ creator, monday, lang }: { creator: string; monday: string; lang: Lang }) {
  const P = workDict(lang).plan;
  const I = P.import;
  const router = useRouter();
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'fill' | 'replace'>('fill');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const parsed = useMemo(() => (text.trim() ? parseSheetPaste(text, monday) : null), [text, monday]);

  async function save() {
    if (!parsed?.rows.length) return;
    setBusy(true);
    setError('');
    try {
      const r = await post({ action: 'import', creator, monday, mode, rows: parsed.rows });
      setMsg(I.done(Number(r.saved) || 0, Number(r.kept) || 0));
      setText('');
      router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Error'); } finally { setBusy(false); }
  }

  return <div className="import-box">
    <p className="muted small">{I.intro}</p>
    <textarea rows={6} value={text} onChange={e => { setText(e.target.value); setMsg(''); }} placeholder={I.paste} aria-label={I.paste} />
    {parsed && <>
      <p className="small" role="status">{parsed.rows.length ? I.preview(parsed.rows.length, parsed.skipped) : I.nothing}</p>
      {parsed.rows.length > 0 && <div className="table-wrap"><table className="small">
        <tbody>{parsed.rows.slice(0, 30).map(r => <tr key={`${r.day}-${r.slot}`}><td>{r.day}</td><td>{P.slot(r.slot)}</td><td>{P.kinds[r.kind]}</td><td>{r.text || '—'}</td><td className="muted">{r.instruction.slice(0, 80) || '—'}</td></tr>)}</tbody>
      </table></div>}
    </>}
    <div className="row">
      <label className="check"><input type="radio" name="import-mode" checked={mode === 'fill'} onChange={() => setMode('fill')} /> {I.fill}</label>
      <label className="check"><input type="radio" name="import-mode" checked={mode === 'replace'} onChange={() => setMode('replace')} /> {I.replace}</label>
      <button type="button" className="btn primary small" disabled={busy || !parsed?.rows.length} onClick={save}>{I.save(parsed?.rows.length ?? 0)}</button>
      {msg && <span className="small ok-text" role="status">{msg}</span>}
      {error && <span className="small danger-text" role="alert">{error}</span>}
    </div>
  </div>;
}

export function CopyPrevWeek({ creator, monday, lang }: { creator: string; monday: string; lang: Lang }) {
  const P = workDict(lang).plan;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  async function run() {
    setBusy(true);
    setMsg('');
    try { const r = await post({ action: 'copy', creator, monday, mode: 'fill' }); setMsg(P.copied(Number(r.saved) || 0)); router.refresh(); }
    catch (e) { setMsg(P.error(e instanceof Error ? e.message : 'Error')); } finally { setBusy(false); }
  }
  return <span className="row">
    <button type="button" className="btn small" disabled={busy} onClick={run}>{P.copyPrev}</button>
    {msg && <span className="small muted" role="status">{msg}</span>}
  </span>;
}
