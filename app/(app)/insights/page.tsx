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
import { buildFindings, conversion, type Area, type Level } from '@/lib/insights';
import { FindingItem } from '@/components/finding-item';
import { NavLink } from '@/components/nav-pending';
import { historyLoadedSince, loadTargets } from '@/lib/settings-data';
import { fmtShortDay, fmtWeekday } from '@/lib/i18n';
import { addDays } from '@/lib/range';
import { accountParam, hrefWith } from '@/lib/url';

export const dynamic = 'force-dynamic';

type Sub = { om_account_id: number; fan_id: string; subscribed_at: string; expires_at: string | null; price_gross: number | null; action: string | null; type: string | null };
type Welcome = { om_account_id: number; fan_id: string; subscribed_at: string; status: string; followups: number | null; welcome_sent_at: string | null };
type Tx = { om_account_id: number; fan_id: string | null; amount: number; type: string | null; occurred_at: string };
type Mass = { om_account_id: number; kind: string; id: string; text: string | null; name: string | null; sent: number | null; viewed: number | null; purchased: number | null; purchased_gross: number | null };
type FanSum = { om_account_id: number; fan_id: string; sales: number; tips: number; last_sale_at: string | null; expires_at: string | null };

// Insights zeigt nur Mass Messages & Skripte, Fans (inkl. Welcome/neue Subs) und Umsatz; Chatter-Befunde stehen unter „Chatters“ (Vorgabe Tan 6.12.).
const GROUPS: { id: 'messages' | 'fans' | 'revenue'; areas: Area[] }[] = [
  { id: 'messages', areas: ['messages'] },
  { id: 'fans', areas: ['fans', 'welcome', 'newsubs'] },
  { id: 'revenue', areas: ['revenue'] },
];
const SHOWN_AREAS = new Set(GROUPS.flatMap(g => g.areas));

export default async function Insights({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('insights'), getT(), searchParams]);
  const I = insightsDict(t.lang);
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, 'today');
  const prev = previousRange(range, APP_TZ);
  const creatorFilter = accountParam(params.creator);
  const db = await createClient();
  const byCreator = <Q,>(q: Q): Q => creatorFilter === null ? q : (q as unknown as { eq: (c: string, v: number) => Q }).eq('om_account_id', creatorFilter);
  const targets = await loadTargets(db);

  const [creators, subs, welcome, txs, prevTxs, mass, fanSums, historySince] = await Promise.all([
    loadCreators(db),
    selectAll<Sub>(() => byCreator(db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at, expires_at, price_gross, action, type')
      .gte('subscribed_at', range.fromIso).lte('subscribed_at', range.toIso).eq('action', 'subscribe')).order('subscribed_at'), ['id']),
    selectAll<Welcome>(() => byCreator(db.from('bt_welcome_status').select('om_account_id, fan_id, subscribed_at, status, followups, welcome_sent_at')
      .gte('subscribed_at', range.fromIso).lte('subscribed_at', range.toIso)), ['om_account_id', 'fan_id']),
    // Käufe der neuen Subs können nach dem Zeitraum liegen: bis jetzt laden.
    selectAll<Tx>(() => byCreator(db.from('bt_transactions').select('om_account_id, fan_id, amount, type, occurred_at')
      .gte('occurred_at', range.fromIso)).order('occurred_at'), ['id']),
    selectAll<Tx>(() => byCreator(db.from('bt_transactions').select('om_account_id, fan_id, amount, type, occurred_at')
      .gte('occurred_at', prev.fromIso).lte('occurred_at', prev.toIso)), ['id']),
    selectAll<Mass>(() => byCreator(db.from('bt_mass_messages').select('om_account_id, kind, id, text, name, sent, viewed, purchased, purchased_gross')
      .gte('created_at', range.fromIso).lte('created_at', range.toIso)), ['om_account_id', 'kind', 'id']),
    selectAll<FanSum>(() => byCreator(db.from('bt_fan_summary').select('om_account_id, fan_id, sales, tips, last_sale_at, expires_at')
      .gte('spent', targets.big_spender_min)), ['om_account_id', 'fan_id']),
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

  const whalesNoPpv = fanSums.filter(f => Number(f.sales) + Number(f.tips) >= targets.big_spender_min
    && (!f.expires_at || Date.parse(f.expires_at) > now)
    && (!f.last_sale_at || now - Date.parse(f.last_sale_at) > targets.whale_no_ppv_days * 86400_000)).length;

  const beforeEnd = (x: Tx) => Date.parse(x.occurred_at) <= Date.parse(range.toIso);
  const findings = buildFindings({
    welcome: welcomeIn, mass: massIn, scripts, trial: trialIn, chatters: [], whalesNoPpv,
    notes: { total: 0, checked: 0, complete: 0 },
    revenue: { now: txs.filter(beforeEnd).reduce((a, x) => a + Number(x.amount), 0), prev: prevTxs.reduce((a, x) => a + Number(x.amount), 0) },
    newSubs: { now: subs.length, prev: 0 },
  }, targets).filter(f => SHOWN_AREAS.has(f.area));
  const count = (l: Level) => findings.filter(f => f.level === l).length;
  const baseParams = { ...rangeQuery(range), creator: creatorFilter?.toString() };
  // Tagesleiste: heute und die 6 Tage davor, je ein Klick.
  const today = dayKey(now);
  const dayLinks = Array.from({ length: 7 }, (_, i) => addDays(today, -i)).map((d, i) => ({
    day: d, label: i === 0 ? t.range.labels.today : i === 1 ? t.range.labels.yesterday : fmtWeekday(t.lang, d),
    href: i === 0 ? hrefWith('/insights', baseParams, { range: 'today', from: undefined, to: undefined })
      : i === 1 ? hrefWith('/insights', baseParams, { range: 'yesterday', from: undefined, to: undefined })
      : hrefWith('/insights', baseParams, { range: 'custom', from: d, to: d }),
  }));
  const singleDay = range.fromDay === range.toDay ? range.fromDay : null;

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
      <FilterLinks base="/insights" param="creator" current={creatorFilter?.toString() ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
    </div>

    <nav className="segmented day-strip" aria-label={I.insights.byDay}>
      {dayLinks.map(d => <NavLink key={d.day} href={d.href} current={singleDay === d.day}>{d.label}</NavLink>)}
    </nav>

    <section className="kpis">
      <div className="kpi"><span>{I.levels.bad}</span><strong className="danger-text">{count('bad')}</strong><small>{I.insights.counts(count('bad'), count('warn'), count('ok'))}</small></div>
      <div className="kpi"><span>{I.levels.warn}</span><strong style={{ color: 'var(--amber)' }}>{count('warn')}</strong><small>{fmtShortDay(t.lang, prev.fromDay)} – {fmtShortDay(t.lang, prev.toDay)} ↔ {fmtShortDay(t.lang, range.fromDay)} – {fmtShortDay(t.lang, range.toDay)}</small></div>
      <div className="kpi"><span>{I.levels.ok}</span><strong className="ok-text">{count('ok')}</strong><small><Link className="link" href="/settings#targets">{I.insights.setTargets} →</Link></small></div>
    </section>

    {findings.length === 0 && <div className="card notice">{I.insights.none}</div>}
    {GROUPS.map(g => {
      const list = findings.filter(f => g.areas.includes(f.area));
      return <section className="card" key={g.id} data-area={g.id}>
        <h2>{I.areas[g.id]} <span className="muted small">· {list.length}</span></h2>
        {list.length === 0 ? <p className="muted small">{I.insights.groupNone}</p>
          : <ul className="findings">{list.map(f => <FindingItem key={f.id} f={f} I={I} sub={f.area !== g.id ? I.areas[f.area] : undefined} />)}</ul>}
      </section>;
    })}
    <p className="muted small"><Link className="link" href={hrefWith('/chatter', rangeQuery(range), {})}>{I.insights.chattersMoved} →</Link></p>
    <p className="muted small">{I.insights.notEnough} {I.insights.weekNote} {historySince ? I.insights.historyNote(historySince.slice(0, 10)) : ''}</p>
  </>;
}
