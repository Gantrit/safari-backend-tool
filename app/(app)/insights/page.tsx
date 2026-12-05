import Link from 'next/link';
import { requirePage } from '@/components/app-shell';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { FilterLinks } from '@/components/filters';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, creatorLabel, dayKey, loadCreators, requestTime, selectAll } from '@/lib/data';
import { previousRange, resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { insightsDict } from '@/lib/i18n-insights';
import { classifySub } from '@/lib/subs';
import { buildFindings, conversion, type Area, type Finding, type Level } from '@/lib/insights';
import { historyLoadedSince, loadTargets } from '@/lib/settings-data';
import { fmtShortDay } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

type Sub = { om_account_id: number; fan_id: string; subscribed_at: string; expires_at: string | null; price_gross: number | null; action: string | null; type: string | null };
type Welcome = { om_account_id: number; fan_id: string; subscribed_at: string; status: string; followups: number | null; welcome_sent_at: string | null };
type Tx = { om_account_id: number; fan_id: string | null; amount: number; type: string | null; occurred_at: string };
type Mass = { om_account_id: number; kind: string; id: string; text: string | null; name: string | null; sent: number | null; viewed: number | null; purchased: number | null; purchased_gross: number | null };
type ChatterRow = { day: string; user_id: number; metrics: Record<string, number | null> };
type FanSum = { om_account_id: number; fan_id: string; sales: number; tips: number; last_sale_at: string | null; expires_at: string | null };

const n = (m: Record<string, number | null>, k: string) => Number(m[k] ?? 0) || 0;
const AREAS: Area[] = ['welcome', 'newsubs', 'messages', 'chatter', 'fans', 'notes', 'revenue'];

export default async function Insights({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('insights'), getT(), searchParams]);
  const I = insightsDict(t.lang);
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, '7d');
  const prev = previousRange(range, APP_TZ);
  const creatorFilter = params.creator ? Number(params.creator) : null;
  const db = await createClient();
  const byCreator = <Q,>(q: Q): Q => creatorFilter === null ? q : (q as unknown as { eq: (c: string, v: number) => Q }).eq('om_account_id', creatorFilter);
  const targets = await loadTargets(db);

  const [creators, subs, welcome, txs, prevTxs, mass, chatterRows, members, fanSums, notes, historySince] = await Promise.all([
    loadCreators(db),
    selectAll<Sub>((a, b) => byCreator(db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at, expires_at, price_gross, action, type')
      .gte('subscribed_at', range.fromIso).lte('subscribed_at', range.toIso).eq('action', 'subscribe')).order('subscribed_at').range(a, b)),
    selectAll<Welcome>((a, b) => byCreator(db.from('bt_welcome_status').select('om_account_id, fan_id, subscribed_at, status, followups, welcome_sent_at')
      .gte('subscribed_at', range.fromIso).lte('subscribed_at', range.toIso)).range(a, b)),
    // Käufe der neuen Subs können nach dem Zeitraum liegen: bis jetzt laden.
    selectAll<Tx>((a, b) => byCreator(db.from('bt_transactions').select('om_account_id, fan_id, amount, type, occurred_at')
      .gte('occurred_at', range.fromIso)).order('occurred_at').range(a, b)),
    selectAll<Tx>((a, b) => byCreator(db.from('bt_transactions').select('om_account_id, fan_id, amount, type, occurred_at')
      .gte('occurred_at', prev.fromIso).lte('occurred_at', prev.toIso)).range(a, b)),
    selectAll<Mass>((a, b) => byCreator(db.from('bt_mass_messages').select('om_account_id, kind, id, text, name, sent, viewed, purchased, purchased_gross')
      .gte('created_at', range.fromIso).lte('created_at', range.toIso)).range(a, b)),
    selectAll<ChatterRow>((a, b) => db.from('bt_chatter_daily').select('day, user_id, metrics').gte('day', range.fromDay).lte('day', range.toDay).range(a, b)),
    db.from('bt_om_members').select('id, name, custom_name'),
    selectAll<FanSum>((a, b) => byCreator(db.from('bt_fan_summary').select('om_account_id, fan_id, sales, tips, last_sale_at, expires_at')
      .gte('total', targets.big_spender_min)).range(a, b)),
    selectAll<{ om_account_id: number; fan_id: string; missing: string[] }>((a, b) => byCreator(db.from('bt_fan_notes_check').select('om_account_id, fan_id, missing')).range(a, b)),
    historyLoadedSince(db),
  ]);

  const shown = creators.filter(c => creatorFilter === null || c.om_account_id === creatorFilter);
  const statusOf = new Map(welcome.map(w => [`${w.om_account_id}:${w.fan_id}`, w]));
  const matched = subs.map(s => {
    const w = statusOf.get(`${s.om_account_id}:${s.fan_id}`);
    return { ...s, w: w && Math.abs(Date.parse(w.subscribed_at) - Date.parse(s.subscribed_at)) <= 3600_000 ? w : null };
  });
  const followupDue = (w: Welcome) => w.status === 'seen' && (w.followups ?? 0) === 0 && !!w.welcome_sent_at && now - Date.parse(w.welcome_sent_at) > targets.followup_after_seen_min * 60_000;

  const welcomeIn = shown.map(c => {
    const list = matched.filter(s => s.om_account_id === c.om_account_id);
    // Welcome-Quote gilt für Free-/Trial-Subs (Vorgabe Tan: 30 % bei Free Subs); bezahlte Subs zählen bei Paid-Accounts mit.
    const free = list.filter(s => classifySub(s) !== 'paid');
    const base = free.length >= 5 ? free : list;
    const checked = base.filter(s => s.w);
    return {
      creator: creatorLabel(c), id: c.om_account_id, subs: base.length, checked: checked.length,
      replied: checked.filter(s => s.w!.status === 'replied').length,
      noMessage: list.filter(s => s.w?.status === 'no_message' && now - Date.parse(s.subscribed_at) > targets.welcome_alert_after_min * 60_000).length,
      seenNoFollowup: list.filter(s => s.w && followupDue(s.w)).length,
    };
  });

  const massIn = shown.map(c => {
    const list = mass.filter(m => m.om_account_id === c.om_account_id);
    const withViews = list.filter(m => m.viewed != null);
    return {
      creator: creatorLabel(c), id: c.om_account_id, count: list.length,
      sent: list.reduce((a, m) => a + (m.sent ?? 0), 0), purchased: list.reduce((a, m) => a + (m.purchased ?? 0), 0),
      revenue: list.reduce((a, m) => a + Number(m.purchased_gross ?? 0), 0),
      viewed: withViews.reduce((a, m) => a + (m.viewed ?? 0), 0), viewedKnown: withViews.reduce((a, m) => a + (m.sent ?? 0), 0),
    };
  });
  const nameOfCreator = new Map(creators.map(c => [c.om_account_id, creatorLabel(c)]));
  const scripts = mass.map(m => ({ creator: nameOfCreator.get(m.om_account_id) ?? '—', id: m.om_account_id, text: (m.name || m.text || '—').replace(/\s+/g, ' ').trim(), sent: m.sent ?? 0, purchased: m.purchased ?? 0, revenue: Number(m.purchased_gross ?? 0), viewed: m.viewed, kind: m.kind }));

  const trialIn = shown.map(c => {
    const list = matched.filter(s => s.om_account_id === c.om_account_id && classifySub(s) !== 'paid' && now - Date.parse(s.subscribed_at) >= targets.trial_buy_days * 86400_000);
    const conv = conversion(list, txs, { days: targets.trial_buy_days, bigMin: targets.big_spender_min, lowMax: targets.low_spender_max, now });
    return { creator: creatorLabel(c), id: c.om_account_id, subs: conv.subs, buyers: conv.buyers };
  });
  // Junge Abos (Kaufzeitraum läuft noch) zählen erst, wenn er vorbei ist: so sinkt die Quote nicht künstlich.

  const memberName = new Map(((members.data ?? []) as { id: number; name: string | null; custom_name: string | null }[]).map(m => [Number(m.id), m.custom_name || m.name || `#${m.id}`]));
  const byUser = new Map<number, ChatterRow[]>();
  for (const r of chatterRows) byUser.set(Number(r.user_id), [...(byUser.get(Number(r.user_id)) ?? []), r]);
  const chatters = [...byUser.entries()].map(([id, list]) => {
    const sum = (k: string) => list.reduce((a, r) => a + n(r.metrics, k), 0);
    return {
      id, name: memberName.get(id) ?? `#${id}`,
      shifts: list.filter(r => n(r.metrics, 'messages_count') > 0 || n(r.metrics, 'sold_messages_price_sum') + n(r.metrics, 'tips_amount_sum') > 0).length,
      ppvSent: sum('paid_messages_count'), ppvSold: sum('sold_messages_count'),
      replySum: sum('reply_time_sum_sec'), replyCount: sum('reply_time_count'),
      revenue: sum('sold_messages_price_sum') + sum('sold_posts_price_sum') + sum('tips_amount_sum'),
    };
  }).filter(c => c.shifts > 0);

  const whalesNoPpv = fanSums.filter(f => Number(f.sales) + Number(f.tips) >= targets.big_spender_min
    && (!f.expires_at || Date.parse(f.expires_at) > now)
    && (!f.last_sale_at || now - Date.parse(f.last_sale_at) > targets.whale_no_ppv_days * 86400_000)).length;

  const notesOf = new Map(notes.map(x => [`${x.om_account_id}:${x.fan_id}`, x]));
  const repliedSubs = matched.filter(s => s.w?.status === 'replied');
  const notesChecked = repliedSubs.filter(s => notesOf.has(`${s.om_account_id}:${s.fan_id}`));
  const notesComplete = notesChecked.filter(s => !notesOf.get(`${s.om_account_id}:${s.fan_id}`)!.missing.length);

  const inRange = (x: Tx) => x.occurred_at <= range.toIso;
  const findings = buildFindings({
    welcome: welcomeIn, mass: massIn, scripts, trial: trialIn, chatters, whalesNoPpv,
    notes: { total: repliedSubs.length, checked: notesChecked.length, complete: notesComplete.length },
    revenue: { now: txs.filter(inRange).reduce((a, x) => a + Number(x.amount), 0), prev: prevTxs.reduce((a, x) => a + Number(x.amount), 0) },
    newSubs: { now: subs.length, prev: 0 },
  }, targets);
  const count = (l: Level) => findings.filter(f => f.level === l).length;
  const baseParams = { ...rangeQuery(range), creator: params.creator };

  return <>
    <div className="page-head">
      <div>
        <h1>{I.insights.title}</h1>
        <p className="muted small">{I.insights.intro}</p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/insights" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={dayKey(now)} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/insights" param="creator" current={params.creator ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
    </div>

    <section className="kpis">
      <div className="kpi"><span>{I.levels.bad}</span><strong className="danger-text">{count('bad')}</strong><small>{I.insights.counts(count('bad'), count('warn'), count('ok'))}</small></div>
      <div className="kpi"><span>{I.levels.warn}</span><strong style={{ color: 'var(--amber)' }}>{count('warn')}</strong><small>{fmtShortDay(t.lang, prev.fromDay)} – {fmtShortDay(t.lang, prev.toDay)} ↔ {fmtShortDay(t.lang, range.fromDay)} – {fmtShortDay(t.lang, range.toDay)}</small></div>
      <div className="kpi"><span>{I.levels.ok}</span><strong className="ok-text">{count('ok')}</strong><small><Link className="link" href="/settings#targets">{I.insights.setTargets} →</Link></small></div>
    </section>

    {findings.length === 0 && <div className="card notice">{I.insights.none}</div>}
    {AREAS.map(area => {
      const list = findings.filter(f => f.area === area);
      if (!list.length) return null;
      return <section className="card" key={area} data-area={area}>
        <h2>{I.areas[area]}</h2>
        <ul className="findings">{list.map(f => <FindingItem key={f.id} f={f} I={I} />)}</ul>
      </section>;
    })}
    <p className="muted small">{I.insights.notEnough} {I.insights.weekNote} {historySince ? I.insights.historyNote(historySince.slice(0, 10)) : ''}</p>
  </>;
}

function FindingItem({ f, I }: { f: Finding; I: ReturnType<typeof insightsDict> }) {
  const text = I.findings[f.code];
  if (!text) return null;
  return <li className={`finding ${f.level}`}>
    <span className={`pill level-${f.level}`}>{I.levels[f.level]}</span>
    <div>
      <strong>{text.title(f.p)}</strong>
      <p className="muted small">{text.action(f.p)}</p>
    </div>
    <Link className="link small" href={f.href}>{I.insights.open} →</Link>
  </li>;
}
