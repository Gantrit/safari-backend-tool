'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { dict, parseLang } from '@/lib/i18n';

// Wenn eine Seite ihre Daten nicht laden kann (z. B. Zeitlimit der Datenbank): klare Meldung statt nackter Fehlerseite.
// Navigation bleibt stehen; „Try again“ lädt die Daten neu.
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [t] = useState(() => dict(parseLang(typeof document === 'undefined' ? null : /(?:^|; )lang=(\w+)/.exec(document.cookie)?.[1])).common);
  useEffect(() => { console.error(error); }, [error]);
  return <section className="card page-error" role="alert">
    <h1>{t.failTitle}</h1>
    <p className="muted">{t.failText}</p>
    <button type="button" className="btn primary" disabled={pending} onClick={() => start(() => { router.refresh(); reset(); })}>{pending ? t.retrying : t.retry}</button>
    {error.digest && <p className="muted small">Code {error.digest}</p>}
  </section>;
}
