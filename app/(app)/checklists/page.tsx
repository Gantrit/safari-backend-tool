import { requirePage } from '@/components/app-shell';
import { CheckRow, ChecklistEditor } from '@/components/checklist';
import { FilterLinks } from '@/components/filters';
import { LocalTime } from '@/components/local-time';
import { NavLink } from '@/components/nav-pending';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { pct, requestTime } from '@/lib/data';
import { getT } from '@/lib/i18n-server';
import { shiftDict } from '@/lib/i18n-shift';
import { fmtDuration, fmtMoney, fmtNum, fmtWeekday } from '@/lib/i18n';
import { hrefWith } from '@/lib/url';
import { addDays, isDay } from '@/lib/mass-plan';
import { shiftAt, shiftHours } from '@/lib/shift-reports';
import { buildDay, progress, type Audience, type ChecklistItem, type Mark } from '@/lib/checklists';

export const dynamic = 'force-dynamic';

type Metrics = Record<string, number | null>;
const n = (m: Metrics, key: string) => Number(m[key] ?? 0) || 0;

// Tägliche Checklisten. Admin: gemeinsame Manager-Liste (3x-Check, Einmal-Checks, Stat-Check) und Stand der Chatter.
// Chatter: nur die eigene Liste.
export default async function Checklists({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [member, t, params] = await Promise.all([requirePage('checklists'), getT(), searchParams]);
  const C = shiftDict(t.lang).check;
  const isAdmin = member.role === 'admin';
  // Schichttag: Shift 1 beginnt im Winter schon um 23 Uhr und gehört zur Liste des nächsten Tages.
  const today = shiftAt(requestTime()).day;
  const day = isDay(params.d) ? params.d : today;
  const audience: Audience = isAdmin && params.list !== 'chatter' ? 'manager' : 'chatter';
  const db = await createClient();

  const [itemRes, markRes, statRes, omRes, teamRes] = await Promise.all([
    db.from('bt_checklist_items').select('id, audience, sections, title, title_de, per_chatter, sort, active').eq('audience', audience).order('sort'),
    (() => {
      const q = db.from('bt_checklist_marks').select('day, owner, item_id, section, subject, title, done_by, done_at').eq('day', day);
      return audience === 'manager' ? q.eq('owner', '') : isAdmin ? q.neq('owner', '') : q.eq('owner', member.email);
    })(),
    audience === 'manager' ? db.from('bt_chatter_daily').select('user_id, metrics').eq('day', day) : null,
    audience === 'manager' ? db.from('bt_om_members').select('id, name, custom_name') : null,
    // Team-Mitglieder sehen per RLS nur sich selbst; der Admin braucht hier alle Namen.
    isAdmin ? createAdminClient().from('bt_team_members').select('email, name, role, active') : null,
  ]);
  if (itemRes.error || markRes.error) throw new Error((itemRes.error ?? markRes.error)!.message);
  const items = (itemRes.data ?? []) as ChecklistItem[];
  const allMarks = ((markRes.data ?? []) as Mark[]).map(m => ({ ...m, day: String(m.day).slice(0, 10) }));
  const myMarks = audience === 'manager' ? allMarks : allMarks.filter(m => m.owner === member.email);
  const team = (teamRes?.data ?? []) as { email: string; name: string | null; role: string; active: boolean }[];
  const personOf = (email: string) => team.find(p => p.email === email)?.name || (email === member.email ? member.name : null) || email;

  const omName = new Map(((omRes?.data ?? []) as { id: number; name: string | null; custom_name: string | null }[]).map(m => [Number(m.id), m.custom_name || m.name || `#${m.id}`]));
  const stats = ((statRes?.data ?? []) as { user_id: number; metrics: Metrics }[]).map(r => {
    const m = r.metrics;
    return {
      id: String(r.user_id), name: omName.get(Number(r.user_id)) ?? `#${r.user_id}`,
      active: n(m, 'messages_count') > 0,
      sales: n(m, 'sold_messages_price_sum') + n(m, 'sold_posts_price_sum') + n(m, 'tips_amount_sum'),
      sent: n(m, 'paid_messages_count'), sold: n(m, 'sold_messages_count'),
      response: n(m, 'reply_time_count') ? n(m, 'reply_time_sum_sec') / n(m, 'reply_time_count') : null,
    };
  }).filter(s => s.active || s.sales > 0).sort((a, b) => a.name.localeCompare(b.name));

  const sections = buildDay(items, myMarks, stats.map(s => ({ id: s.id, name: s.name })), t.lang);
  const total = progress(sections.flatMap(s => s.entries));
  const isFuture = day > today;
  const base = { d: day === today ? undefined : day, list: audience === 'chatter' && isAdmin ? 'chatter' : undefined };
  const href = (d: string) => hrefWith('/checklists', base, { d: d === today ? undefined : d });
  const chatters = team.filter(p => p.role === 'chatter' && p.active);
  const perPerson = audience === 'chatter' && isAdmin ? chatters.map(p => {
    const marks = allMarks.filter(m => m.owner === p.email);
    return { ...p, ...progress(buildDay(items, marks, [], t.lang).flatMap(s => s.entries)), last: marks.map(m => m.done_at).sort().at(-1) ?? null };
  }) : [];

  return <>
    <div className="page-head">
      <div><h1>{C.title}</h1><p className="muted small">{C.intro} {C.dayStart(shiftHours(1, day).slice(0, 2))}</p></div>
      <div className="head-actions"><div className="week-nav">
        <div className="segmented">
          <NavLink href={href(addDays(day, -1))}><span aria-hidden="true">←</span><span className="sr-only">{C.prevDay}</span></NavLink>
          <NavLink href={href(today)} current={day === today}>{C.today}</NavLink>
          <NavLink href={href(addDays(day, 1))}><span aria-hidden="true">→</span><span className="sr-only">{C.nextDay}</span></NavLink>
        </div>
        <form action="/checklists" method="get" className="row">
          {base.list && <input type="hidden" name="list" value={base.list} />}
          <input key={day} type="date" name="d" defaultValue={day} aria-label={C.goTo} />
          <button className="link-btn small">{C.goTo}</button>
        </form>
      </div></div>
    </div>
    {isAdmin && <div className="filters"><FilterLinks base="/checklists" param="list" current={audience === 'manager' ? '' : 'chatter'} params={base}
      options={[{ value: '', label: C.lists.manager }, { value: 'chatter', label: C.lists.chatter }]} /></div>}

    <p className="summary-line" id="day-progress">{fmtWeekday(t.lang, day)}{total.total > 0 && <> · {C.progress(total.done, total.total)}</>}</p>
    {total.total > 0 && <div className="meter check-meter"><i style={{ width: `${(total.done / total.total) * 100}%`, background: 'var(--green)' }} /></div>}
    {isFuture && <p className="notice small">{C.future}</p>}
    {sections.length === 0 && <p className="card muted" data-empty="1">{isAdmin ? C.emptyAdmin : C.empty}</p>}

    {sections.map(s => <details key={`${day}-${s.section}`} className="card check-section" data-section={s.section} open={s.done < s.total}>
      <summary><h2>{C.sections[s.section]} <span className={`pill small ${s.done === s.total ? 'level-ok' : ''}`}>{s.done}/{s.total}</span></h2></summary>
      <ul className="check-list">{s.entries.map(e => <CheckRow key={`${day}|${e.itemId}|${e.section}|${e.subject}`} entry={e} day={day} disabled={isFuture}
        who={audience === 'manager' && e.done ? personOf(e.done.by) : null} lang={t.lang} />)}</ul>
    </details>)}

    {audience === 'manager' && <section className="card" id="stat-check">
      <h2>{C.stats}</h2>
      <p className="muted small">{C.statsHint}</p>
      {stats.length === 0 ? <p className="muted">{C.noStats}</p> : <div className="table-wrap"><table>
        <thead><tr><th>{C.statCols.chatter}</th><th className="num">{C.statCols.response}</th><th className="num">{C.statCols.sales}</th><th className="num">{C.statCols.unlock}</th><th className="num">{C.statCols.ppv}</th></tr></thead>
        <tbody>{stats.map(s => <tr key={s.id}><td><strong>{s.name}</strong></td><td className="num">{fmtDuration(s.response)}</td><td className="num">{fmtMoney(t.lang, s.sales)}</td>
          <td className="num">{pct(s.sold, s.sent)}</td><td className="num">{fmtNum(t.lang, s.sold)} / {fmtNum(t.lang, s.sent)}</td></tr>)}</tbody>
      </table></div>}
    </section>}

    {perPerson.length > 0 && items.length > 0 && <section className="card" id="chatter-progress">
      <h2>{C.team}</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>{C.teamCols.person}</th><th className="num">{C.teamCols.done}</th><th>{C.teamCols.last}</th></tr></thead>
        <tbody>{perPerson.map(p => <tr key={p.email} data-person={p.email}><td><strong>{p.name || p.email}</strong></td><td className="num">{p.done}/{p.total}</td><td><LocalTime iso={p.last} withDate lang={t.lang} /></td></tr>)}</tbody>
      </table></div>
    </section>}

    {isAdmin && <details className="card" id="edit-list"><summary><h2>{C.edit.title}</h2></summary><ChecklistEditor key={audience} items={items} audience={audience} lang={t.lang} /></details>}
  </>;
}
