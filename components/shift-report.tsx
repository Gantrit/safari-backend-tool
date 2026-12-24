'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Lang } from '@/lib/i18n';
import { shiftDict } from '@/lib/i18n-shift';
import { COUNT_FIELDS, MONEY_FIELDS, SHIFTS, TEXT_FIELDS, type NumberField, type ShiftReport, type TextField } from '@/lib/shift-reports';

type Values = { day: string; shift: string; creator_slug: string } & Record<NumberField | TextField, string>;

type Suggestion = { day: string; shift: number };
const valuesOf = (r: ShiftReport | null, today: string, suggest?: Suggestion): Values => {
  const v = { day: r?.day ?? suggest?.day ?? today, shift: String(r?.shift ?? suggest?.shift ?? ''), creator_slug: r?.creator_slug ?? '' } as Values;
  for (const f of [...MONEY_FIELDS, ...COUNT_FIELDS]) v[f] = r?.[f] == null ? '' : String(r[f]);
  for (const f of TEXT_FIELDS) v[f] = r?.[f] ?? '';
  return v;
};

/** Report schreiben oder ändern. Neu: Formular bleibt offen und behält Datum und Shift für das nächste Model. */
export function ShiftReportForm({ report, creators, today, lang, suggest, onDone }: {
  report: ShiftReport | null; creators: { slug: string; name: string }[]; today: string; lang: Lang; suggest?: Suggestion; onDone?: () => void;
}) {
  const R = shiftDict(lang).report;
  const router = useRouter();
  const [v, setV] = useState(() => valuesOf(report, today, suggest));
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle');
  const [error, setError] = useState<{ field: string | null; text: string } | null>(null);
  const set = (f: keyof Values, value: string) => { setV(x => ({ ...x, [f]: value })); setState('idle'); setError(null); };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setState('busy');
    setError(null);
    try {
      const res = await fetch('/api/shift-reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...v, id: report?.id }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const field = typeof body.field === 'string' ? body.field : null;
        const text = R.errors[body.code ?? field ?? ''] ?? (field && field in R.fields ? R.invalid(R.fields[field as keyof typeof R.fields]) : body.error || `Error ${res.status}`);
        setError({ field, text });
        setState('idle');
        return;
      }
      setState('saved');
      if (!report) setV({ ...valuesOf(null, today), day: v.day, shift: v.shift });
      router.refresh();
      onDone?.();
    } catch (err) {
      setError({ field: null, text: err instanceof Error ? err.message : 'Error' });
      setState('idle');
    }
  }

  const invalid = (f: string) => (error?.field === f ? true : undefined);
  return <form className="roster-form report-form" onSubmit={save} aria-label={report ? R.edit : R.add}>
    <div className="report-grid">
      <label>{R.fields.day}<input type="date" value={v.day} max={today} required aria-invalid={invalid('day')} title={R.dayHint} onChange={e => set('day', e.target.value)} /></label>
      <label>{R.fields.shift}<select value={v.shift} required onChange={e => set('shift', e.target.value)}>
        <option value="">{R.choose}</option>{SHIFTS.map(s => <option key={s} value={s}>{R.shift(s, v.day || today)}</option>)}</select></label>
      <label>{R.fields.creator_slug}<select value={v.creator_slug} required onChange={e => set('creator_slug', e.target.value)}>
        <option value="">{R.choose}</option>{creators.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select></label>
      {[...MONEY_FIELDS, ...COUNT_FIELDS].map(f => <label key={f}>{R.fields[f]}
        <input inputMode={f === 'gross' || f === 'net' ? 'decimal' : 'numeric'} value={v[f]} required={f === 'gross'} maxLength={14} aria-invalid={invalid(f)}
          placeholder={f === 'net' ? R.netHint : undefined} onChange={e => set(f, e.target.value)} /></label>)}
    </div>
    <p className="muted small">{R.dayHint}</p>
    <div className="form-grid">
      {TEXT_FIELDS.map(f => <label key={f}>{R.fields[f]}<textarea rows={3} maxLength={4000} value={v[f]} placeholder={R.ph[f]} onChange={e => set(f, e.target.value)} /></label>)}
    </div>
    <div className="row">
      <button className="btn primary small" disabled={state === 'busy'}>{state === 'busy' ? R.saving : R.save}</button>
      {onDone && <button type="button" className="link-btn small" onClick={onDone}>{R.cancel}</button>}
      {state === 'saved' && <span className="small ok-text" role="status">{R.saved}</span>}
      {error && <span className="small danger-text" role="alert">{error.text}</span>}
    </div>
  </form>;
}

export function ReportActions({ report, creators, today, lang }: { report: ShiftReport; creators: { slug: string; name: string }[]; today: string; lang: Lang }) {
  const R = shiftDict(lang).report;
  const router = useRouter();
  const [mode, setMode] = useState<'idle' | 'edit' | 'confirm' | 'busy'>('idle');
  const [error, setError] = useState('');

  async function del() {
    if (mode !== 'confirm') { setMode('confirm'); return; }
    setMode('busy');
    const res = await fetch(`/api/shift-reports?id=${encodeURIComponent(report.id)}`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) { setError(`Error ${res?.status ?? ''}`); setMode('idle'); return; }
    router.refresh();
  }

  if (mode === 'edit') return <ShiftReportForm report={report} creators={creators} today={today} lang={lang} onDone={() => setMode('idle')} />;
  return <div className="row">
    <button type="button" className="link-btn small" onClick={() => setMode('edit')}>{R.edit}</button>
    <button type="button" className="link-btn small" disabled={mode === 'busy'} onClick={del}>{mode === 'confirm' ? R.confirmDel : R.del}</button>
    {error && <span className="small danger-text" role="alert">{error}</span>}
  </div>;
}
