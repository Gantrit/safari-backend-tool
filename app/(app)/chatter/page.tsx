import { requireMemberOrRedirect } from '@/components/app-shell';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { LineChart } from '@/components/charts';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, dayKey, pct, requestTime, selectAll } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { fmtDuration, fmtMoney, fmtNum, fmtShortDay } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

type Row = { day: string; user_id: number; metrics: Record<string, number | null> };
type Member = { id: number; name: string | null; custom_name: string | null };

const COLORS = ['var(--accent)', 'var(--teal)', 'var(--pink)', 'var(--violet)', 'var(--blue)', 'var(--green)'];
// Jeder Chatter arbeitet eine Schicht von 8 Stunden pro Tag (Vorgabe Tan, 04.12.2026).
const SHIFT_HOURS = 8;

const n = (m: Record<string, number | null>, key: string) => Number(m[key] ?? 0) || 0;
// Umsatz, den OnlyMonsters dem Chatter zuordnet: verkaufte Nachrichten, Posts und Trinkgeld
const revenueOf = (m: Record<string, number | null>) => n(m, 'sold_messages_price_sum') + n(m, 'sold_posts_price_sum') + n(m, 'tips_amount_sum');

export default async function Chatter({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requireMemberOrRedirect(), getT(), searchParams]);
  const L = t.chatter;
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, '7d');
  const money = (v: number) => fmtMoney(t.lang, v);

  const db = await createClient();
  const [rows, members] = await Promise.all([
    selectAll<Row>((a, b) => db.from('bt_chatter_daily').select('day, user_id, metrics').gte('day', range.fromDay).lte('day', range.toDay).order('day').range(a, b)),
    db.from('bt_om_members').select('id, name, custom_name'),
  ]);
  const nameOf = new Map(((members.data ?? []) as Member[]).map(m => [Number(m.id), m.custom_name || m.name || `#${m.id}`]));

  const byUser = new Map<number, Row[]>();
  for (const r of rows) byUser.set(Number(r.user_id), [...(byUser.get(Number(r.user_id)) ?? []), r]);

  const stats = [...byUser.entries()].map(([userId, list]) => {
    const sum = (key: string) => list.reduce((s, r) => s + n(r.metrics, key), 0);
    const revenue = list.reduce((s, r) => s + revenueOf(r.metrics), 0);
    const shifts = list.filter(r => n(r.metrics, 'messages_count') > 0 || revenueOf(r.metrics) > 0).length;
    const ppvSent = sum('paid_messages_count');
    const ppvSold = sum('sold_messages_count');
    const messages = sum('messages_count');
    const chats = sum('chats_count');
    return {
      userId, name: nameOf.get(userId) ?? `#${userId}`,
      revenue, shifts,
      perHour: shifts ? revenue / (shifts * SHIFT_HOURS) : null,
      ppvSent, ppvSold,
      ppvRevenue: sum('sold_messages_price_sum'),
      tips: sum('tips_amount_sum'),
      messages, chats,
      replySum: sum('reply_time_sum_sec'), replyCount: sum('reply_time_count'),
      perDay: range.days.map(d => { const r = list.find(x => x.day === d); return r ? revenueOf(r.metrics) : 0; }),
    };
  }).filter(s => s.messages > 0 || s.revenue > 0).sort((a, b) => b.revenue - a.revenue);

  const total = stats.reduce((a, s) => ({
    revenue: a.revenue + s.revenue, shifts: a.shifts + s.shifts, sold: a.sold + s.ppvSold, sent: a.sent + s.ppvSent,
    messages: a.messages + s.messages, replySum: a.replySum + s.replySum, replyCount: a.replyCount + s.replyCount,
  }), { revenue: 0, shifts: 0, sold: 0, sent: 0, messages: 0, replySum: 0, replyCount: 0 });
  const top = stats.slice(0, COLORS.length);
  const baseParams = rangeQuery(range);

  return <>
    <div className="page-head">
      <div>
        <h1>{L.title}</h1>
        <p className="muted small">{L.intro}</p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/chatter" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={dayKey(now)} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>

    {rows.length === 0 && <div className="card notice">{L.noData}</div>}

    <section className="kpis">
      <div className="kpi"><span>{L.revenue}</span><strong>{money(total.revenue)}</strong><small>{L.revenueHint}</small></div>
      <div className="kpi"><span>{L.perHour}</span><strong>{total.shifts ? money(total.revenue / (total.shifts * SHIFT_HOURS)) : '—'}</strong><small>{L.perHourHint(SHIFT_HOURS)}</small></div>
      <div className="kpi"><span>{L.ppv}</span><strong>{total.sent} → {total.sold}</strong><small>{L.cols.buyRate} {pct(total.sold, total.sent)}</small></div>
      <div className="kpi"><span>{L.responseTime}</span><strong>{fmtDuration(total.replyCount ? total.replySum / total.replyCount : null)}</strong><small>{L.responseHint}</small></div>
      <div className="kpi"><span>{L.messages}</span><strong>{fmtNum(t.lang, total.messages)}</strong><small>{stats.length} {L.activeChatters.toLowerCase()}</small></div>
    </section>

    {range.days.length > 1 && top.length > 0 && <section className="card">
      <div className="chart-head"><h2>{L.perDay}</h2>
        <div className="legend">{top.map((s, i) => <span key={s.userId}><i style={{ background: COLORS[i] }} />{s.name}</span>)}</div></div>
      <LineChart width={1200} height={260} format={v => money(v)}
        labels={range.days.map(d => fmtShortDay(t.lang, d))}
        series={top.map((s, i) => ({ name: s.name, color: COLORS[i], values: s.perDay }))} />
    </section>}

    <section className="card">
      <h2>{L.perChatter}</h2>
      <div className="table-wrap"><table>
        <thead><tr>
          <th>{L.cols.chatter}</th><th className="num">{L.cols.revenue}</th><th className="num">{L.cols.perHour}</th>
          <th className="num">{L.cols.ppvSent}</th><th className="num">{L.cols.ppvSold}</th><th className="num">{L.cols.buyRate}</th>
          <th className="num">{L.cols.ppvRevenue}</th><th className="num">{L.cols.avgPpv}</th><th className="num">{L.cols.tips}</th>
          <th className="num">{L.cols.messages}</th><th className="num">{L.cols.chats}</th><th className="num">{L.cols.response}</th>
        </tr></thead>
        <tbody>{stats.map(s => <tr key={s.userId}>
          <td><strong>{s.name}</strong><div className="muted small">{s.shifts} × {SHIFT_HOURS} h</div></td>
          <td className="num"><strong>{money(s.revenue)}</strong></td>
          <td className="num"><strong>{s.perHour == null ? '—' : money(s.perHour)}</strong></td>
          <td className="num">{s.ppvSent}</td>
          <td className="num">{s.ppvSold}</td>
          <td className="num">{pct(s.ppvSold, s.ppvSent)}</td>
          <td className="num">{money(s.ppvRevenue)}</td>
          <td className="num">{s.ppvSold ? money(s.ppvRevenue / s.ppvSold) : '—'}</td>
          <td className="num">{money(s.tips)}</td>
          <td className="num">{fmtNum(t.lang, s.messages)}</td>
          <td className="num">{s.chats}</td>
          <td className="num"><strong>{fmtDuration(s.replyCount ? s.replySum / s.replyCount : null)}</strong></td>
        </tr>)}</tbody>
      </table></div>
      <p className="muted small">{L.footnote(SHIFT_HOURS)}</p>
    </section>
  </>;
}
