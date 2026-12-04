'use client';

import { useState } from 'react';

type Note = { id: string; title: string | null; note: string; pinned: boolean; updated_at: string };

// Lädt die OnlyMonsters-Notizen eines Fans erst auf Klick (spart API-Aufrufe).
export function FanNotes({ account, fan }: { account: number; fan: string }) {
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [notes, setNotes] = useState<Note[]>([]);
  const [error, setError] = useState('');

  async function load() {
    if (state === 'done') { setState('idle'); return; }
    setState('loading');
    try {
      const response = await fetch(`/api/fans/notes?account=${account}&fan=${encodeURIComponent(fan)}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || `Fehler ${response.status}`);
      setNotes(body.notes ?? []);
      setState('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fehler');
      setState('error');
    }
  }

  return <div className="notes">
    <button type="button" className="link-btn small" onClick={load} aria-expanded={state === 'done'}>
      {state === 'loading' ? 'Lädt…' : state === 'done' ? 'Notizen ausblenden' : 'Notizen'}
    </button>
    {state === 'error' && <div className="muted small">{error}</div>}
    {state === 'done' && (notes.length === 0
      ? <div className="muted small">Keine Notizen in OnlyMonsters.</div>
      : <ul className="note-list">{notes.map(n => <li key={n.id}>
        {n.pinned && <span className="pill small">angepinnt</span>} {n.title && <strong>{n.title}: </strong>}{n.note}
        <div className="muted small">{new Date(n.updated_at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>
      </li>)}</ul>)}
  </div>;
}
