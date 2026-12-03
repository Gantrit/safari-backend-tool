'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function RefreshButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function run() {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/sync', { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok && response.status !== 207) throw new Error(body.error || `Fehler ${response.status}`);
      const errors = Array.isArray(body.errors) ? body.errors.length : 0;
      setMessage(errors ? `Aktualisiert, ${errors} Fehler (siehe Sync-Protokoll)` : 'Aktualisiert');
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Aktualisierung fehlgeschlagen');
    } finally {
      setBusy(false);
    }
  }

  return <div className="refresh">
    <button className="btn" onClick={run} disabled={busy}>{busy ? 'Lädt von OnlyMonsters…' : 'Jetzt aktualisieren'}</button>
    {message && <span className="muted small" role="status">{message}</span>}
  </div>;
}
