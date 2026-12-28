import { requirePage } from '@/components/app-shell';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { LineChart } from '@/components/charts';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, dayKey, pct, requestTime, selectAll } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { fmtDuration, fmtMoney, fmtNum, fmtShortDay } from '@/lib/i18n';
import { ChatterTable } from '@/components/chatter-table';
import { loadTargets } from '@/lib/settings-data';
import { insightsDict } from '@/lib/i18n-insights';
import { buildFindings } from '@/lib/insights';
import { FindingItem } from '@/components/finding-item';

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
  const [, t, params] = await Promise.all([requirePage('chatter'), getT(), searchParams]);
  const L = t.chatter;
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, '7d');
  const money = (v: number) => fmtMoney(t.lang, v);

  const db = await createClient();
  const [rows, members, targets, replied, notes] = await Promise.all([
    selectAll<Row>(() => db.from('bt_chatter_daily').select('day, user_id, metrics').gte('day', range.fromDay).lte('day', range.toDay), ['day', 'user_id']),
    db.from('bt_om_members').select('id, name, custom_name'),
    loadTargets(db),
    // Notizen: neue Subs des Zeitraums, die geantwortet haben (mit ihnen wird gechattet).
    selectAll<{ om_account_id: number; fan_id: string }>(() => db.from('bt_welcome_status').select('om_account_id, fan_id')
      .eq('status', 'replied').gte('subscribed_at', range.fromIso).lte('subscribed_at', range.toIso), ['om_account_id', 'fan_id']),
    selectAll<{ om_account_id: number; fan_id: string; missing: string[] }>(() => db.from('bt_fan_notes_check').select('om_account_id, fan_id, missing'), ['om_account_id', 'fan_id']),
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
      fans: sum('fans_count'), ai: sum('ai_generated_messages_count'), templates: sum('template_messages_count'), copied: sum('copied_messages_count'),
      words: sum('words_count_sum'), unsent: sum('unsent_messages_count'), freeMedia: sum('free_media_messages_count'),
      perDay: range.days.map(d => { const r = list.find(x => x.day === d); return r ? revenueOf(r.metrics) : 0; }),
    };
  }).filter(s => s.messages > 0 || s.revenue > 0).sort((a, b) => b.revenue - a.revenue);

  const total = stats.reduce((a, s) => ({
    revenue: a.revenue + s.revenue, shifts: a.shifts + s.shifts, sold: a.sold + s.ppvSold, sent: a.sent + s.ppvSent,
    messages: a.messages + s.messages, replySum: a.replySum + s.replySum, replyCount: a.replyCount + s.replyCount,
  }), { revenue: 0, shifts: 0, sold: 0, sent: 0, messages: 0, replySum: 0, replyCount: 0 });
  const top = stats.slice(0, COLORS.length);

  // Chatter-Insights (früher auf der Insights-Seite): Antwortzeit, PPVs pro Schicht, PPV-Kaufquote, Notizen.
  const I = insightsDict(t.lang);
  const notesOf = new Map(notes.map(x => [`${x.om_account_id}:${x.fan_id}`, x]));
  const notesChecked = replied.filter(r => notesOf.has(`${r.om_account_id}:${r.fan_id}`));
  const notesComplete = notesChecked.filter(r => !notesOf.get(`${r.om_account_id}:${r.fan_id}`)!.missing.length);
  const findings = buildFindings({
    welcome: [], mass: [], scripts: [], trial: [], whalesNoPpv: 0, revenue: { now: 0, prev: 0 }, newSubs: { now: 0, prev: 0 },
    chatters: stats.map(s => ({ id: s.userId, name: s.name, shifts: s.shifts, ppvSent: s.ppvSent, ppvSold: s.ppvSold, replySum: s.replySum, replyCount: s.replyCount, revenue: s.revenue })),
    notes: { total: replied.length, checked: notesChecked.length, complete: notesComplete.length },
  }, targets).filter(f => f.area === 'chatter' || f.area === 'notes');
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
      <ChatterTable lang={t.lang} shiftHours={SHIFT_HOURS}
        defaults={['revenue', 'perHour', 'ppvSent', 'ppvPerShift', 'ppvSold', 'buyRate', 'response', 'messages']}
        targets={{ response: targets.response_time_max_sec, ppvPerShift: targets.ppv_sent_per_shift_min, ppvBuyRate: targets.ppv_buy_rate_min }}
        labels={{ ...L.cols, ...L.extraCols }}
        stats={stats.map(s => ({ userId: s.userId, name: s.name, shifts: s.shifts, revenue: s.revenue, perHour: s.perHour, ppvSent: s.ppvSent, ppvSold: s.ppvSold,
          ppvRevenue: s.ppvRevenue, tips: s.tips, messages: s.messages, chats: s.chats, fans: s.fans, reply: s.replyCount ? s.replySum / s.replyCount : null,
          ai: s.ai, templates: s.templates, copied: s.copied, words: s.words, unsent: s.unsent, freeMedia: s.freeMedia }))} />
      <p className="muted small">{L.footnote(SHIFT_HOURS)}</p>
    </section>

    <section className="card" id="chatter-insights" data-area="chatter">
      <h2>{I.insights.chatterTitle} <span className="muted small">· {findings.length}</span></h2>
      <p className="muted small">{I.insights.chatterIntro}</p>
      {findings.length === 0 ? <p className="muted small">{I.insights.groupNone} {I.insights.notEnough}</p>
        : <ul className="findings">{findings.map(f => <FindingItem key={f.id} f={f} I={I} sub={I.areas[f.area]} />)}</ul>}
    </section>
  </>;
}
