'use client';

import { dict } from '@/lib/i18n';
import { FormEvent, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

const t = dict('en').login;

type Mode = 'password' | 'link' | 'forgot';
const ERRORS: Record<string, string> = {
  invalid: t.invalid, tooMany: t.tooMany, unconfirmed: t.unconfirmed, failed: t.failed,
};

export default function LoginPage() {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [mode, setMode] = useState<Mode>('password');
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Ältere Links landen mit #access_token direkt hier: an /auth/session weitergeben (behält das Fragment).
    if (/access_token=/.test(window.location.hash)) { window.location.replace(`/auth/session${window.location.hash}`); return; }
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const query = new URLSearchParams(window.location.search);
    if (hash.get('error') || hash.get('error_description') || query.get('error')) {
      window.history.replaceState(null, '', '/login');
      setMessage({ text: t.linkExpired, ok: false });
    }
  }, []);

  const switchTo = (m: Mode) => { setMode(m); setMessage(null); };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      if (mode === 'password') {
        const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier, password }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) { setMessage({ text: ERRORS[data.error] ?? t.failed, ok: false }); return; }
        setMessage({ text: t.signingIn, ok: true });
        // Volle Seitenladung: Proxy und Layout lesen die frischen Cookies.
        window.location.replace('/');
        return;
      }
      if (mode === 'forgot') {
        const res = await fetch('/api/auth/forgot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) { setMessage({ text: ERRORS[data.error] ?? t.failed, ok: false }); return; }
        setMessage({ text: t.resetSent, ok: true });
        return;
      }
      const { error } = await createClient().auth.signInWithOtp({
        email: identifier.trim(),
        options: { emailRedirectTo: `${window.location.origin}/auth/callback`, shouldCreateUser: false },
      });
      if (error) throw error;
      setMessage({ text: t.linkSent, ok: true });
    } catch (error) {
      setMessage({ text: error instanceof Error && /rate limit/i.test(error.message) ? t.tooMany : t.failed, ok: false });
    } finally {
      setBusy(false);
    }
  }

  const intro = mode === 'password' ? t.pwIntro : mode === 'forgot' ? t.forgotIntro : t.linkIntro;
  const submitLabel = mode === 'password' ? t.signIn : mode === 'forgot' ? t.sendReset : t.sendLink;

  return <main className="login-page"><section className="login-card">
    <div className="brand"><span className="brand-mark">S</span><span><strong>SAFARI</strong><small>BACKEND</small></span></div>
    <h1>{mode === 'forgot' ? t.forgotTitle : t.welcome}</h1>
    <p className="muted">{intro}</p>
    {mode !== 'forgot' && <div className="segmented" role="group" aria-label={t.method}>
      <button type="button" aria-pressed={mode === 'password'} onClick={() => switchTo('password')}>{t.password}</button>
      <button type="button" aria-pressed={mode === 'link'} onClick={() => switchTo('link')}>{t.emailLink}</button>
    </div>}
    <form onSubmit={submit} className="stack" aria-label={mode === 'forgot' ? t.forgotTitle : t.signIn}>
      {mode === 'link'
        ? <label>{t.email}<input required type="email" autoComplete="email" value={identifier} onChange={e => setIdentifier(e.target.value)} /></label>
        : <label>{t.identifier}<input required type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} value={identifier} onChange={e => setIdentifier(e.target.value)} /></label>}
      {mode === 'password' && <div className="pw-field">
        <label>{t.password}<input required type={showPw ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
        <button type="button" className="link-btn small" aria-pressed={showPw} onClick={() => setShowPw(v => !v)}>{showPw ? t.hide : t.show}</button>
      </div>}
      <button className="btn primary" disabled={busy}>{busy ? t.wait : submitLabel}</button>
    </form>
    {mode === 'password' && <button type="button" className="link-btn small" onClick={() => switchTo('forgot')}>{t.forgot}</button>}
    {mode === 'forgot' && <button type="button" className="link-btn small" onClick={() => switchTo('password')}>{t.backToLogin}</button>}
    {message && <p className={`small ${message.ok ? 'muted' : 'err-text'}`} role="status">{message.text}</p>}
    {mode === 'forgot' && <p className="muted small">{t.forgotHelp}</p>}
  </section></main>;
}
