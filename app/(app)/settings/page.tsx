import { requireAdmin } from '@/components/app-shell';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/i18n-server';
import { CreatorToggle, InviteForm, MemberRow, type CreatorRow, type Row } from './team';
import { HistoryButton, NotesTemplateForm, TargetsForm } from './targets';
import { TelegramSettings } from './telegram';
import { insightsDict } from '@/lib/i18n-insights';
import { historyLoadedSince, loadNotesTemplateLines, loadTargets } from '@/lib/settings-data';

export const dynamic = 'force-dynamic';
// „Fan-Historie laden“ läuft als Server-Aktion bis zu ~200 s.
export const maxDuration = 300;

export default async function Settings() {
  const [me, t] = await Promise.all([requireAdmin(), getT()]);
  const L = t.settings;
  // RLS lässt Admins alle Team-Einträge lesen.
  const db = await createClient();
  const { data, error } = await db.from('bt_team_members').select('*').order('role').order('created_at');
  const rows: Row[] = (data ?? []).map(r => ({
    email: r.email, name: r.name ?? null, username: r.username ?? null, role: r.role, active: r.active,
    pages: Array.isArray(r.pages) ? r.pages : null,
    invitedAt: r.invited_at ?? null, invitedBy: r.invited_by ?? null,
  }));
  const active = rows.filter(r => r.active).length;
  const T = insightsDict(t.lang).targets;
  const [targets, noteLines, historySince, creatorsRes] = await Promise.all([loadTargets(db), loadNotesTemplateLines(db), historyLoadedSince(db),
    db.from('bt_creators').select('*').order('name')]);
  const creators: CreatorRow[] = (creatorsRes.data ?? []).map(c => ({
    om_account_id: c.om_account_id, label: c.name || c.username || String(c.om_account_id), username: c.username ?? null, archived: !!c.archived, active: c.active !== false,
  })).sort((a, b) => Number(a.archived) - Number(b.archived) || a.label.localeCompare(b.label));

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

    <section className="card" id="creators">
      <h2>{L.creators}</h2>
      <p className="muted small">{L.creatorsIntro}</p>
      {creatorsRes.error ? <p className="muted small">{L.results.failed} {creatorsRes.error.message}</p>
        : <ul className="creator-list">{creators.map(c => <CreatorToggle key={c.om_account_id} creator={c} lang={t.lang} />)}</ul>}
    </section>

    <TelegramSettings db={db} lang={t.lang} />

    <section className="card" id="targets">
      <h2>{T.title}</h2>
      <p className="muted small">{T.intro}</p>
      <TargetsForm lang={t.lang} targets={targets} />
    </section>

    <section className="card" id="notes-template">
      <h2>{T.notesTitle}</h2>
      <p className="muted small">{T.notesIntro}</p>
      <NotesTemplateForm lang={t.lang} lines={noteLines} />
    </section>

    <section className="card" id="history">
      <h2>{T.history}</h2>
      <p className="muted small">{T.historyIntro}{historySince ? ` ${insightsDict(t.lang).insights.historyNote(historySince.slice(0, 10))}` : ''}</p>
      <HistoryButton lang={t.lang} />
    </section>

    <section className="card">
      <h2>{L.howTitle}</h2>
      <ul className="how-list">{L.how.map(line => <li key={line} className="small">{line}</li>)}</ul>
    </section>
  </>;
}
