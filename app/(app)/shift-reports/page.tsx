import { requirePage } from '@/components/app-shell';
import { DateRangePicker } from '@/components/date-range';
import { FilterLinks } from '@/components/filters';
import { ReportActions, ShiftReportForm } from '@/components/shift-report';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { APP_TZ, dayKey, requestTime, selectAll } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { shiftDict } from '@/lib/i18n-shift';
import { fmtMoney, fmtNum, fmtWeekday } from '@/lib/i18n';
import { loadRoster } from '@/lib/roster';
import { groupTotals, SHIFTS, suggestShift, totals, type ShiftReport, type Totals } from '@/lib/shift-reports';

export const dynamic = 'force-dynamic';

const COLS = 'id, day, shift, creator_slug, gross, net, mm_replies, chat_engagements, ppvs_sent, ppvs_unlocked, needs, buyers, notes, created_by, created_at, updated_at';
const numOrNull = (v: unknown) => (v == null ? null : Number(v));

// Shift Reports im kompakten Format (Tan 15.12.). Chatter sehen und ändern nur ihre eigenen, Admin alle.
export default async function ShiftReports({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [member, t, params] = await Promise.all([requirePage('shiftreports'), getT(), searchParams]);
  const R = shiftDict(t.lang).report;
  const isAdmin = member.role === 'admin';
  const now = requestTime();
  const today = dayKey(now);
  const range = resolveRange(params, now, APP_TZ, '7d');
  const db = await createClient();
  const [roster, teamRes] = await Promise.all([
    loadRoster(db, { all: true }),
    isAdmin ? createAdminClient().from('bt_team_members').select('email, name') : null,
  ]);
  const creator = roster.find(c => c.slug === params.c)?.slug ?? null;
  const shift = SHIFTS.find(s => String(s) === params.s) ?? null;
  const rows = (await selectAll<ShiftReport>((a, b) => {
    let q = db.from('bt_shift_reports').select(COLS).gte('day', range.fromDay).lte('day', range.toDay);
    if (!isAdmin) q = q.eq('created_by', member.email);
    if (creator) q = q.eq('creator_slug', creator);
    if (shift) q = q.eq('shift', shift);
    return q.order('day', { ascending: false }).order('shift', { ascending: false }).order('id').range(a, b);
  })).map(r => ({ ...r, day: String(r.day).slice(0, 10), gross: numOrNull(r.gross), net: numOrNull(r.net) }));

  const nameOf = new Map(roster.map(c => [c.slug, c.name]));
  const people = new Map(((teamRes?.data ?? []) as { email: string; name: string | null }[]).map(p => [p.email, p.name || p.email]));
  const active = roster.filter(c => c.active).map(c => ({ slug: c.slug, name: c.name }));
  const money = (v: number | null) => fmtMoney(t.lang, v);
  const num = (v: number | null) => fmtNum(t.lang, v);
  const rate = (x: Totals) => (x.rate == null ? '—' : `${Math.round(x.rate * 100)} %`);
  const sum = totals(rows);
  const baseParams = { ...rangeQuery(range), c: creator ?? undefined, s: shift ? String(shift) : undefined };
  const label = (by: string, key: string) => (by === 'creator_slug' ? nameOf.get(key) ?? key : by === 'shift' ? R.shift(key, today) : people.get(key) ?? key);
  const groups = (['creator_slug', 'shift', ...(isAdmin ? ['created_by' as const] : [])] as const);

  return <>
    <div className="page-head">
      <div><h1>{R.title}</h1><p className="muted small">{R.intro}{!isAdmin && ` ${R.own}`}</p></div>
      <div className="head-actions"><DateRangePicker base="/shift-reports" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={today} lang={t.lang} /></div>
    </div>
    <details className="card" id="new-report" open={!isAdmin}><summary><h2>{R.add}</h2></summary>
      <ShiftReportForm report={null} creators={active} today={today} lang={t.lang} suggest={suggestShift(now)} /></details>
    <div className="filters">
      <FilterLinks base="/shift-reports" param="c" current={creator ?? ''} params={baseParams} options={[{ value: '', label: R.allCreators }, ...roster.filter(c => c.active || c.slug === creator).map(c => ({ value: c.slug, label: c.name }))]} />
      <FilterLinks base="/shift-reports" param="s" current={shift ? String(shift) : ''} params={baseParams} options={[{ value: '', label: R.allShifts }, ...SHIFTS.map(s => ({ value: String(s), label: R.shift(s, today) }))]} />
    </div>

    <section className="kpis">
      <div className="kpi"><span>{R.kpis.reports}</span><strong>{num(sum.reports)}</strong></div>
      <div className="kpi"><span>{R.kpis.gross}</span><strong>{money(sum.gross)}</strong></div>
      <div className="kpi"><span>{R.kpis.net}</span><strong>{money(sum.net)}</strong></div>
      <div className="kpi"><span>{R.kpis.rate}</span><strong>{rate(sum)}</strong><small>{num(sum.ppvs_unlocked)} / {num(sum.ppvs_sent)}</small></div>
      <div className="kpi"><span>{R.kpis.replies}</span><strong>{num(sum.mm_replies)}</strong></div>
      <div className="kpi"><span>{R.kpis.engagements}</span><strong>{num(sum.chat_engagements)}</strong></div>
    </section>

    {rows.length > 0 && groups.map(by => <section key={by} className="card" data-group={by}>
      <h2>{R.by[by]}</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>{by === 'created_by' ? R.person : R.fields[by]}</th><th className="num">{R.kpis.reports}</th><th className="num">{R.kpis.gross}</th><th className="num">{R.kpis.net}</th>
          <th className="num">{R.kpis.ppv}</th><th className="num">{R.kpis.rate}</th><th className="num">{R.kpis.replies}</th><th className="num">{R.kpis.engagements}</th></tr></thead>
        <tbody>{groupTotals(rows, by).map(g => <tr key={g.key} data-key={g.key}><td><strong>{label(by, g.key)}</strong></td><td className="num">{num(g.reports)}</td><td className="num">{money(g.gross)}</td><td className="num">{money(g.net)}</td>
          <td className="num">{num(g.ppvs_unlocked)} / {num(g.ppvs_sent)}</td><td className="num">{rate(g)}</td><td className="num">{num(g.mm_replies)}</td><td className="num">{num(g.chat_engagements)}</td></tr>)}</tbody>
      </table></div>
    </section>)}

    <section id="reports">
      <h2>{R.list}</h2>
      {rows.length === 0 && <p className="card muted" data-empty="1">{R.none}</p>}
      {rows.map(r => <article key={r.id} className="card report-card" data-report={r.id}>
        <div className="row spread">
          <h3>{nameOf.get(r.creator_slug) ?? r.creator_slug} <span className="muted small">{fmtWeekday(t.lang, r.day)} · {R.shift(r.shift, r.day)}{isAdmin && ` · ${R.writtenBy(people.get(r.created_by) ?? r.created_by)}`}</span></h3>
          <strong>{money(r.gross)} <span className="muted small">{R.kpis.net} {money(r.net)}</span></strong>
        </div>
        <p className="small muted">{R.kpis.ppv}: {num(r.ppvs_unlocked)} / {num(r.ppvs_sent)} · {R.kpis.replies}: {num(r.mm_replies)} · {R.kpis.engagements}: {num(r.chat_engagements)}</p>
        {(['needs', 'buyers', 'notes'] as const).filter(f => r[f]).map(f => <p key={f} className="small pre"><strong>{R.fields[f]}:</strong> {r[f]}</p>)}
        <ReportActions report={r} creators={roster.filter(c => c.active || c.slug === r.creator_slug).map(c => ({ slug: c.slug, name: c.name }))} today={today} lang={t.lang} />
      </article>)}
    </section>
    <p className="muted small">{R.footnote}</p>
  </>;
}
