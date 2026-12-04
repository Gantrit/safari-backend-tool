'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { dict, type Lang } from '@/lib/i18n';

export function RefreshButton({ lang }: { lang: Lang }) {
  const t = dict(lang).common;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function run() {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/sync', { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok && response.status !== 207) throw new Error(body.error || t.error(response.status));
      const errors = Array.isArray(body.errors) ? body.errors.length : 0;
      setMessage(errors ? t.refreshErrors(errors) : body.background ? t.refreshedBackground : t.refreshed);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t.refreshFailed);
    } finally {
      setBusy(false);
    }
  }

  return <div className="refresh">
    <button className="btn" onClick={run} disabled={busy}>{busy ? t.refreshing : t.refresh}</button>
    {message && <span className="muted small" role="status">{message}</span>}
  </div>;
}
