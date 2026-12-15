'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { dict } from '@/lib/i18n';
import { afterLinkPath } from '@/lib/access';
import { createClient } from '@/lib/supabase/client';

const t = dict('en').login;

// Landet nach Links aus E-Mails (Einladung, Passwort-Reset, Login-Link) mit #access_token=…&refresh_token=…&type=….
// Setzt die Sitzung im Browser (Cookies) und geht weiter: Reset/Einladung → Passwort setzen, sonst Startseite.
// Volle Seitenladung statt router.replace, damit Proxy und Layout die neuen Cookies sicher sehen.
export default function SessionFromLink() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const access = hash.get('access_token');
    const refresh = hash.get('refresh_token');
    const type = hash.get('type');
    window.history.replaceState(null, '', '/auth/session');
    if (hash.get('error') || !access || !refresh) { window.location.replace('/login?error=link'); return; }
    createClient().auth.setSession({ access_token: access, refresh_token: refresh }).then(({ error }) => {
      if (error) { setFailed(true); return; }
      window.location.replace(afterLinkPath(type));
    });
  }, []);
  return <main className="login-page"><section className="login-card">
    <div className="brand"><span className="brand-mark">S</span><span><strong>SAFARI</strong><small>BACKEND</small></span></div>
    <p className="muted" role="status">{failed ? t.linkExpired : t.signingIn}</p>
    {failed && <Link className="btn" href="/login">{t.backToLogin}</Link>}
  </section></main>;
}
