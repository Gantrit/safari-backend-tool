'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Lang } from '@/lib/i18n';
import { workDict } from '@/lib/i18n-work';

// Notiz zu einem Fan schreiben (Creator-Tab). Nach dem Speichern lädt die Seite neu und zeigt sie in der Liste.
export function AddFanNote({ account, fan, lang }: { account: number; fan: string; lang: Lang }) {
  const N = workDict(lang).creators.notes;
  const router = useRouter();
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) { setError(N.empty); return; }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/creators/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account, fan, text, title }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Error ${res.status}`);
      setText('');
      setTitle('');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  }

  return <form className="note-form" onSubmit={save}>
    <input type="text" value={title} onChange={e => setTitle(e.target.value)} placeholder={N.titlePh} aria-label={N.titlePh} maxLength={80} />
    <textarea value={text} onChange={e => setText(e.target.value)} placeholder={N.placeholder} aria-label={N.add} rows={3} maxLength={4000} />
    <div className="row">
      <button className="btn primary small" disabled={busy}>{busy ? N.saving : N.save}</button>
      {error && <span className="small danger-text" role="alert">{error}</span>}
    </div>
  </form>;
}

export function DeleteFanNote({ id, lang }: { id: string; lang: Lang }) {
  const N = workDict(lang).creators.notes;
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [error, setError] = useState('');

  async function run() {
    if (state === 'idle') { setState('confirm'); return; }
    setState('busy');
    // Ohne Verbindung wirft fetch: der Knopf muss danach wieder bedienbar sein.
    const res = await fetch(`/api/creators/notes?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) { setError(body?.error || `Error ${res?.status ?? ''}`); setState('idle'); return; }
    router.refresh();
  }

  return <>
    <button type="button" className="link-btn small" onClick={run} disabled={state === 'busy'}>{state === 'confirm' ? N.confirmDel : N.del}</button>
    {error && <span className="small danger-text">{error}</span>}
  </>;
}
