import { requireAdmin } from '@/components/app-shell';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/i18n-server';
import { InviteForm, MemberRow, type Row } from './team';

export const dynamic = 'force-dynamic';

export default async function Settings() {
  const [me, t] = await Promise.all([requireAdmin(), getT()]);
  const L = t.settings;
  // RLS lässt Admins alle Team-Einträge lesen.
  const db = await createClient();
  const { data, error } = await db.from('bt_team_members').select('*').order('role').order('created_at');
  const rows: Row[] = (data ?? []).map(r => ({
    email: r.email, name: r.name ?? null, role: r.role, active: r.active,
    pages: Array.isArray(r.pages) ? r.pages : null,
    invitedAt: r.invited_at ?? null, invitedBy: r.invited_by ?? null,
  }));
  const active = rows.filter(r => r.active).length;

  return <>
    <div className="page-head">
      <div>
        <h1>{L.title}</h1>
        <p className="muted small">{L.intro}</p>
      </div>
    </div>

    <section className="card">
      <h2>{L.invite}</h2>
      <InviteForm lang={t.lang} />
    </section>

    <section className="card">
      <div className="chart-head">
        <h2>{L.team} <span className="muted small">· {active} {L.active.toLowerCase()} · {rows.length - active} {L.revoked.toLowerCase()}</span></h2>
      </div>
      {error && <p className="muted small">{L.results.failed} {error.message}</p>}
      <div className="table-wrap"><table className="team-table">
        <thead><tr><th>{L.cols.person}</th><th>{L.cols.role}</th><th>{L.cols.pages}</th><th>{L.cols.status}</th><th>{L.cols.actions}</th></tr></thead>
        <tbody>{rows.map(r => <MemberRow key={r.email} row={r} self={r.email === me.email} lang={t.lang} />)}</tbody>
      </table></div>
    </section>

    <section className="card">
      <h2>{L.howTitle}</h2>
      <ul className="how-list">{L.how.map(line => <li key={line} className="small">{line}</li>)}</ul>
    </section>
  </>;
}
