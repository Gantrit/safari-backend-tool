'use client';

import { useActionState, useState } from 'react';
import Link from 'next/link';
import { dict, type Lang } from '@/lib/i18n';
import { MIN_PASSWORD } from '@/lib/access';
import { changePassword, type PwResult } from './actions';

export function PasswordForm({ lang, setMode }: { lang: Lang; setMode: boolean }) {
  const A = dict(lang).account;
  const [show, setShow] = useState(false);
  // Kontrollierte Felder: React leert Formulare nach jeder Aktion; bei Fehlern bleiben die Eingaben stehen.
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [state, action, pending] = useActionState(async (prev: PwResult, form: FormData) => {
    const r = await changePassword(prev, form);
    if (r?.ok) { setPw(''); setConfirm(''); }
    return r;
  }, null);
  const text = state && (state.code === 'saved' ? A.saved : state.code === 'failed' || state.code === 'weak' ? `${A.errors[state.code]} ${state.detail ?? ''}` : A.errors[state.code]);
  return <form action={action} className="stack pw-form" aria-label={setMode ? A.setTitle : A.changeTitle}>
    <label>{A.newPassword}<input name="password" type={show ? 'text' : 'password'} required minLength={MIN_PASSWORD} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></label>
    <label>{A.confirm}<input name="confirm" type={show ? 'text' : 'password'} required minLength={MIN_PASSWORD} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} /></label>
    <label className="check"><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} />{A.showPasswords}</label>
    <div className="invite-actions">
      <button className="btn primary" disabled={pending}>{pending ? A.saving : A.savePassword}</button>
      {state && <span role="status" className={`small ${state.ok ? 'ok-text' : 'err-text'}`}>{text}</span>}
    </div>
    {state?.ok && setMode && <Link className="btn" href="/">{A.continue}</Link>}
  </form>;
}
