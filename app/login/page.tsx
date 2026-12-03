'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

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
          options: { emailRedirectTo: `${window.location.origin}/auth/callback`, shouldCreateUser: false },
        });
        if (error) throw error;
        setMessage('Login-Link verschickt. Schau in dein Postfach.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Anmeldung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-page"><section className="login-card">
    <div className="brand"><span className="brand-mark">S</span><span><strong>SAFARI</strong><small>BACKEND</small></span></div>
    <h1>Willkommen zurück</h1>
    <p className="muted">{mode === 'link' ? 'Du bekommst einen sicheren Login-Link per E-Mail.' : 'Melde dich mit deinem Passwort an.'}</p>
    <div className="segmented" role="group" aria-label="Login-Methode">
      <button type="button" aria-pressed={mode === 'link'} onClick={() => { setMode('link'); setMessage(''); }}>E-Mail-Link</button>
      <button type="button" aria-pressed={mode === 'password'} onClick={() => { setMode('password'); setMessage(''); }}>Passwort</button>
    </div>
    <form onSubmit={submit} className="stack">
      <label>E-Mail<input required type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
      {mode === 'password' && <label>Passwort<input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>}
      <button className="btn primary" disabled={busy}>{busy ? 'Bitte warten…' : mode === 'password' ? 'Anmelden' : 'Login-Link senden'}</button>
    </form>
    {message && <p className="muted small" role="status">{message}</p>}
  </section></main>;
}
