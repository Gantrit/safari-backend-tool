import { requireMemberOrRedirect } from '@/components/app-shell';
import { createAdminClient } from '@/lib/supabase/server';
import { getT } from '@/lib/i18n-server';
import { PasswordForm } from './password-form';

export const dynamic = 'force-dynamic';

// Eigenes Konto: wer bin ich, Benutzername, Passwort setzen/ändern, abmelden. Für jedes aktive Team-Mitglied.
export default async function Account({ searchParams }: { searchParams: Promise<{ set?: string }> }) {
  const [me, t, sp] = await Promise.all([requireMemberOrRedirect(), getT(), searchParams]);
  const A = t.account;
  const { data } = await createAdminClient().from('bt_team_members').select('username').eq('email', me.email).maybeSingle();
  const username = (data?.username as string | null | undefined) ?? null;
  const setMode = sp.set === 'password';
  return <>
    <div className="page-head"><div><h1>{A.title}</h1><p className="muted small">{A.intro}</p></div></div>
    {setMode && <div className="notice" role="alert">{A.setPrompt}</div>}
    <section className="card">
      <h2>{A.profile}</h2>
      <dl className="account-facts">
        <dt>{A.name}</dt><dd>{me.name || '—'}</dd>
        <dt>{A.email}</dt><dd>{me.email}</dd>
        <dt>{A.username}</dt><dd>{username ?? <span className="muted">{A.noUsername}</span>}</dd>
        <dt>{A.role}</dt><dd>{t.settings.roles[me.role]}</dd>
      </dl>
      <p className="muted small">{A.loginHint}</p>
    </section>
    <section className="card" id="password">
      <h2>{setMode ? A.setTitle : A.changeTitle}</h2>
      <p className="muted small">{A.pwRule}</p>
      <PasswordForm lang={t.lang} setMode={setMode} />
    </section>
    <section className="card">
      <h2>{A.signOutTitle}</h2>
      <p className="muted small">{A.signOutText}</p>
      <form action="/api/auth/signout" method="post"><button className="btn">{t.common.signOut}</button></form>
    </section>
  </>;
}
