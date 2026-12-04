'use client';

import { dict } from '@/lib/i18n';
import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

const t = dict('en').login;

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'link' | 'password'>('link');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const supabase = createClient();
      if (mode === 'password') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        router.replace('/');
        router.refresh();
      } else {
        const { error } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: { emailRedirectTo: `${window.location.origin}/auth/callback`, shouldCreateUser: true },
        });
        if (error) throw error;
        setMessage(t.linkSent);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t.failed);
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-page"><section className="login-card">
    <div className="brand"><span className="brand-mark">S</span><span><strong>SAFARI</strong><small>BACKEND</small></span></div>
    <h1>{t.welcome}</h1>
    <p className="muted">{mode === 'link' ? t.linkIntro : t.pwIntro}</p>
    <div className="segmented" role="group" aria-label={t.method}>
      <button type="button" aria-pressed={mode === 'link'} onClick={() => { setMode('link'); setMessage(''); }}>{t.emailLink}</button>
      <button type="button" aria-pressed={mode === 'password'} onClick={() => { setMode('password'); setMessage(''); }}>{t.password}</button>
    </div>
    <form onSubmit={submit} className="stack">
      <label>{t.email}<input required type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
      {mode === 'password' && <label>{t.password}<input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>}
      <button className="btn primary" disabled={busy}>{busy ? t.wait : mode === 'password' ? t.signIn : t.sendLink}</button>
    </form>
    {message && <p className="muted small" role="status">{message}</p>}
  </section></main>;
}
