'use client';

import { dict, LOCALE, type Lang } from '@/lib/i18n';
import { useState } from 'react';
import { noteToText } from '@/lib/targets';

type Note = { id: string; title: string | null; note: string; pinned: boolean; updated_at: string };
type AiNote = { summary: string; fields: { label: string; value: string }[]; message_count: number };

// Lädt die OnlyMonsters-Notizen eines Fans erst auf Klick (spart API-Aufrufe).
// „AI summary“ lässt den Chat zusammenfassen und speichert das Ergebnis unter Notes.
export function FanNotes({ account, fan, lang = 'en', ai = false }: { account: number; fan: string; lang?: Lang; ai?: boolean }) {
  const t = dict(lang).notes;
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [notes, setNotes] = useState<Note[]>([]);
  const [error, setError] = useState('');

  async function load() {
    if (state === 'done') { setState('idle'); return; }
    setState('loading');
    try {
      const response = await fetch(`/api/fans/notes?account=${account}&fan=${encodeURIComponent(fan)}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || `Error ${response.status}`);
      setNotes(body.notes ?? []);
      setState('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
      setState('error');
    }
  }

  return <div className="notes">
    <button type="button" className="link-btn small" onClick={load} aria-expanded={state === 'done'}>
      {state === 'loading' ? t.loading : state === 'done' ? t.hide : t.show}
    </button>
    {ai && <> · <AiSummaryButton account={account} fan={fan} lang={lang} /></>}
    {state === 'error' && <div className="muted small">{error}</div>}
    {state === 'done' && (notes.length === 0
      ? <div className="muted small">{t.none}</div>
      : <ul className="note-list">{notes.map(n => <li key={n.id}>
        {n.pinned && <span className="pill small">{t.pinned}</span>} {n.title && <strong>{n.title}: </strong>}<span className="pre">{noteToText(n.note)}</span>
        <div className="muted small">{new Date(n.updated_at).toLocaleString(LOCALE[lang], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })}</div>
      </li>)}</ul>)}
  </div>;
}

export function AiSummaryButton({ account, fan, lang = 'en', again = false }: { account: number; fan: string; lang?: Lang; again?: boolean }) {
  const t = dict(lang).notes;
  const [state, setState] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [note, setNote] = useState<AiNote | null>(null);
  const [error, setError] = useState('');

  async function run() {
    if (state === 'running') return;
    setState('running');
    setError('');
    try {
      const response = await fetch('/api/fans/ai-note', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account, fan }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.code === 'not_configured' ? t.aiNotConfigured : body.error || `Error ${response.status}`);
      setNote(body.note);
      setState('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
      setState('error');
    }
  }

  return <>
    <button type="button" className="link-btn small" onClick={run} disabled={state === 'running'} title={t.aiHint} data-testid="ai-summary">
      {state === 'running' ? t.aiRunning : again ? t.aiAgain : t.ai}
    </button>
    {state === 'error' && <div className="muted small danger-text">{error}</div>}
    {state === 'done' && note && <div className="ai-note">
      <AiFields fields={note.fields} summary={note.summary} />
      <div className="muted small">{t.aiSaved} · {t.page.messages(note.message_count)}</div>
    </div>}
  </>;
}

/** Felder einer KI-Notiz; leere Felder als „—“. */
export function AiFields({ fields, summary }: { fields: { label: string; value: string }[]; summary: string }) {
  return <>
    {summary && <p className="small ai-summary">{summary}</p>}
    <dl className="ai-fields">{fields.map(f => <div key={f.label}><dt>{f.label}</dt><dd className={f.value ? undefined : 'muted'}>{f.value || '—'}</dd></div>)}</dl>
  </>;
}
