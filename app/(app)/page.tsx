import Link from 'next/link';
import { requirePage } from '@/components/app-shell';
import { FilterLinks } from '@/components/filters';
import { accountParam, hrefWith } from '@/lib/url';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { LocalTime } from '@/components/local-time';
import { Donut, LineChart, Sparkline } from '@/components/charts';
import { createClient } from '@/lib/supabase/server';
import {
  APP_TZ, requestTime, creatorLabel, dayKey, hourOf, isSale, isSubscriptionPayment, isTip, loadCreators, pct, selectAll, timeAxis,
} from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { fmtMoney, type Dict } from '@/lib/i18n';
import { SUB_KINDS, SUB_KIND_LABEL, classifySub, isNewSub, isReturning, type SubKind } from '@/lib/subs';

export const dynamic = 'force-dynamic';

type Sub = { om_account_id: number; fan_id: string; subscribed_at: string; action: string | null; type: string | null; price_gross: number | null };
type Tx = { om_account_id: number; amount: number; type: string | null; occurred_at: string };
type Welcome = { om_account_id: number; fan_id: string; status: string; subscribed_at: string };

const KIND_COLOR: Record<SubKind, string> = { paid: 'var(--blue)', free: 'var(--teal)', trial: 'var(--pink)' };
const REV_COLOR = { subs: 'var(--pink)', messages: 'var(--violet)', tips: 'var(--teal)', other: 'var(--muted)' };

function greeting(now: number, t: Dict) {
  const hour = hourOf(new Date(now).toISOString());
  return hour < 11 ? t.dash.morning : hour < 18 ? t.dash.day : t.dash.evening;
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [member, t, params] = await Promise.all([requirePage('overview'), getT(), searchParams]);
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ);
  const creatorFilter = accountParam(params.creator);
  const money = (v: number) => fmtMoney(t.lang, v);
  const L = t.dash;

  const db = await createClient();
  const byCreator = <Q,>(q: Q): Q => creatorFilter === null ? q : (q as unknown as { eq: (c: string, v: number) => Q }).eq('om_account_id', creatorFilter);
  const [creators, subsRaw, txs, welcomeRaw, lastRun] = await Promise.all([
    loadCreators(db),
    selectAll<Sub>(() => byCreator(db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at, action, type, price_gross')
      .gte('subscribed_at', range.fromIso).lte('subscribed_at', range.toIso).neq('action', 'prolong').neq('action', 'webhook')).order('subscribed_at'), ['id']),
    selectAll<Tx>(() => byCreator(db.from('bt_transactions').select('om_account_id, amount, type, occurred_at')
      .gte('occurred_at', range.fromIso).lte('occurred_at', range.toIso)).order('occurred_at'), ['id']),
    selectAll<Welcome>(() => byCreator(db.from('bt_welcome_status').select('om_account_id, fan_id, status, subscribed_at')
      .gte('subscribed_at', range.fromIso).lte('subscribed_at', range.toIso)).order('subscribed_at'), ['om_account_id', 'fan_id']),
    db.from('bt_sync_runs').select('finished_at, status').not('finished_at', 'is', null).order('finished_at', { ascending: false }).limit(1).maybeSingle(),
  ]);

  // Platzhalter-Abos aus dem Webhook (action "webhook") ersetzt der nächste Sync; sie zählen nicht doppelt.
  const subs = subsRaw.filter(s => isNewSub(s));
  const { labels, series } = timeAxis(range, t);

  const byKind = Object.fromEntries(SUB_KINDS.map(k => [k, subs.filter(s => classifySub(s) === k)])) as Record<SubKind, Sub[]>;
  const sales = txs.filter(t => isSale(t.type));
  const sum = (rows: Tx[]) => rows.reduce((s, t) => s + Number(t.amount), 0);
  const revenue = {
    subs: sum(txs.filter(t => isSubscriptionPayment(t.type))),
    messages: sum(sales),
    tips: sum(txs.filter(t => isTip(t.type))),
    total: sum(txs),
  };
  const other = Math.max(0, revenue.total - revenue.subs - revenue.messages - revenue.tips);
  // Welcome-Quote nur für Erst-Abos (Rückkehrer werden auch geprüft, zählen hier aber nicht mit).
  const firstKeys = new Set(subs.filter(s => !isReturning(s)).map(s => `${s.om_account_id}:${s.fan_id}`));
  const welcome = welcomeRaw.filter(w => firstKeys.has(`${w.om_account_id}:${w.fan_id}`));
  const replied = welcome.filter(w => w.status === 'replied').length;

  const perCreator = creators.filter(c => creatorFilter === null || c.om_account_id === creatorFilter).map(c => {
    const s = subs.filter(x => x.om_account_id === c.om_account_id);
    const t = txs.filter(x => x.om_account_id === c.om_account_id);
    const w = welcome.filter(x => x.om_account_id === c.om_account_id);
    const sl = t.filter(x => isSale(x.type));
    return {
      creator: c,
      subs: s.length,
      kinds: Object.fromEntries(SUB_KINDS.map(k => [k, s.filter(x => classifySub(x) === k).length])) as Record<SubKind, number>,
      returning: s.filter(isReturning).length,
      revenue: sum(t),
      subsRevenue: sum(t.filter(x => isSubscriptionPayment(x.type))),
      sales: sl.length,
      salesRevenue: sum(sl),
      tips: sum(t.filter(x => isTip(x.type))),
      welcomeChecked: w.length,
      replied: w.filter(x => x.status === 'replied').length,
    };
  }).sort((a, b) => b.revenue - a.revenue);

  const hasData = creators.length > 0;
  const firstName = (member.name || '').split(' ')[0];
  const baseParams = { ...rangeQuery(range), creator: creatorFilter?.toString() };

  return <>
    <div className="page-head">
      <div>
        <h1>{greeting(now, t)}{firstName ? `, ${firstName}` : ''}!</h1>
        <p className="muted small">{t.common.timesIn(APP_TZ)} {t.common.lastSync} <LocalTime lang={t.lang} iso={lastRun.data?.finished_at ?? null} withDate /></p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={dayKey(now)} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/" param="creator" current={creatorFilter?.toString() ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
    </div>

    {!hasData && <div className="card notice">{t.common.noData}</div>}

    <section className="overview">
      <div className="card stat big">
        <Sparkline values={series(txs, t => t.occurred_at, t => Number(t.amount))} color="var(--teal)" />
        <strong>{money(revenue.total)}</strong><span>{L.totalRevenue}</span>
      </div>
      <div className="stat-stack">
        <div className="card stat">
          <div className="stat-row"><strong>{subs.length}</strong><Sparkline values={series(subs, s => s.subscribed_at)} color="var(--teal)" /></div>
          <span>{L.newSubs} <small className="muted">· {L.returning(subs.filter(isReturning).length)}</small></span>
        </div>
        <div className="card stat">
          <div className="stat-row"><strong>{sales.length}</strong><small className="muted">{L.avg} {sales.length ? money(revenue.messages / sales.length) : '—'}</small></div>
          <span>{L.sales}</span>
        </div>
      </div>
      <div className="card split">
        <Donut label={L.revenueSplit} parts={[
          { name: L.subs, value: revenue.subs, color: REV_COLOR.subs },
          { name: L.messages, value: revenue.messages, color: REV_COLOR.messages },
          { name: L.tips, value: revenue.tips, color: REV_COLOR.tips },
          { name: L.other, value: other, color: REV_COLOR.other },
        ]} />
        <div className="split-list">
          <div className="split-item" style={{ borderColor: REV_COLOR.subs }}><strong>{money(revenue.subs)}</strong><span>{L.subs}</span></div>
          <div className="split-item" style={{ borderColor: REV_COLOR.messages }}><strong>{money(revenue.messages)}</strong><span>{L.messages}</span></div>
          <div className="split-item" style={{ borderColor: REV_COLOR.tips }}><strong>{money(revenue.tips)}</strong><span>{L.tips}</span></div>
        </div>
      </div>
    </section>

    <section className="chart-grid">
      <div className="card">
        <div className="chart-head">
          <div><strong className="chart-total">{subs.length}</strong><span className="muted">Subscriptions</span></div>
          <div className="legend">{SUB_KINDS.map(k => <span key={k} title={k === 'paid' ? L.paidHint : k === 'trial' ? L.trialHint : L.freeHint}>
            <i style={{ background: KIND_COLOR[k] }} />{SUB_KIND_LABEL[k]} {byKind[k].length}</span>)}</div>
        </div>
        <LineChart labels={labels} series={SUB_KINDS.map(k => ({ name: SUB_KIND_LABEL[k], color: KIND_COLOR[k], values: series(byKind[k], s => s.subscribed_at) }))} />
      </div>
      <div className="card">
        <div className="chart-head">
          <div><strong className="chart-total">{money(revenue.total)}</strong><span className="muted">{L.revenue}</span></div>
          <div className="legend">
            <span><i style={{ background: REV_COLOR.subs }} />{L.subs}</span>
            <span><i style={{ background: REV_COLOR.messages }} />{L.messages}</span>
            <span><i style={{ background: REV_COLOR.tips }} />{L.tips}</span>
          </div>
        </div>
        <LineChart labels={labels} format={v => money(v)} series={[
          { name: L.subs, color: REV_COLOR.subs, values: series(txs.filter(t => isSubscriptionPayment(t.type)), t => t.occurred_at, t => Number(t.amount)) },
          { name: L.messages, color: REV_COLOR.messages, values: series(sales, t => t.occurred_at, t => Number(t.amount)) },
          { name: L.tips, color: REV_COLOR.tips, values: series(txs.filter(t => isTip(t.type)), t => t.occurred_at, t => Number(t.amount)) },
        ]} />
      </div>
    </section>

    <section className="card">
      <div className="chart-head">
        <h2>{L.compare} · {t.range.labels[range.key]}</h2>
        <Link className="link" href={hrefWith('/welcome', baseParams, {})}>{L.welcomeLink}</Link>
      </div>
      <div className="table-wrap"><table>
        <thead><tr>
          <th>{L.cols.creator}</th><th className="num">{L.cols.newSubs}</th><th className="num">{L.cols.paid}</th><th className="num">{L.cols.free}</th><th className="num">{L.cols.trial}</th><th className="num">{L.cols.returning}</th>
          <th className="num">{L.cols.welcomeReplied}</th><th className="num">{L.cols.revenue}</th><th className="num">{L.cols.subs}</th><th className="num">{L.cols.sales}</th><th className="num">{L.cols.avgSale}</th><th className="num">{L.cols.tips}</th><th></th>
        </tr></thead>
        <tbody>{perCreator.map(r => <tr key={r.creator.om_account_id}>
          <td><strong>{creatorLabel(r.creator)}</strong><div className="muted small">@{r.creator.username}</div></td>
          <td className="num">{r.subs}</td>
          <td className="num">{r.kinds.paid}</td>
          <td className="num">{r.kinds.free}</td>
          <td className="num">{r.kinds.trial}</td>
          <td className="num">{r.returning}</td>
          <td className="num">{r.replied} <span className="muted small">{pct(r.replied, r.welcomeChecked)}</span></td>
          <td className="num">{money(r.revenue)}</td>
          <td className="num">{money(r.subsRevenue)}</td>
          <td className="num">{r.sales}</td>
          <td className="num">{r.sales ? money(r.salesRevenue / r.sales) : '—'}</td>
          <td className="num">{money(r.tips)}</td>
          <td><Link className="link" href={`${hrefWith('/subs', rangeQuery(range), { creator: String(r.creator.om_account_id), status: 'open' })}#fans`}>{L.subsLink}</Link></td>
        </tr>)}</tbody>
      </table></div>
      <p className="muted small">{L.footnote(replied, welcome.length)}</p>
    </section>
  </>;
}
