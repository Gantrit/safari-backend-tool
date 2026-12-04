import Link from 'next/link';
import { AppShell, requireMemberOrRedirect } from '@/components/app-shell';
import { FilterLinks } from '@/components/filters';
import { RefreshButton } from '@/components/refresh-button';
import { LocalTime } from '@/components/local-time';
import { Donut, LineChart, Sparkline } from '@/components/charts';
import { createClient } from '@/lib/supabase/server';
import {
  APP_TZ, RANGE_DAYS, RANGE_LABEL, requestTime, creatorLabel, dayKey, hourOf, isSale, isSubscriptionPayment, isTip, lastDays, loadCreators, money, parseRange, pct, selectAll,
} from '@/lib/data';
import { SUB_KINDS, SUB_KIND_LABEL, classifySub, isNewSub, isReturning, type SubKind } from '@/lib/subs';

export const dynamic = 'force-dynamic';

type Sub = { om_account_id: number; fan_id: string; subscribed_at: string; action: string | null; type: string | null; price_gross: number | null };
type Tx = { om_account_id: number; amount: number; type: string | null; occurred_at: string };
type Welcome = { om_account_id: number; status: string; subscribed_at: string };

const KIND_COLOR: Record<SubKind, string> = { paid: 'var(--blue)', free: 'var(--teal)', trial: 'var(--pink)' };
const REV_COLOR = { subs: 'var(--pink)', messages: 'var(--violet)', tips: 'var(--teal)', other: 'var(--muted)' };

function greeting(now: number) {
  const hour = hourOf(new Date(now).toISOString());
  return hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend';
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const member = await requireMemberOrRedirect();
  const params = await searchParams;
  const range = parseRange(params.range);
  const creatorFilter = params.creator ? Number(params.creator) : null;
  const now = requestTime();
  const days = lastDays(RANGE_DAYS[range]);
  const firstKey = days[0];
  const since = new Date(now - (RANGE_DAYS[range] + 1) * 86400_000).toISOString();

  const db = await createClient();
  const [creators, allSubs, allTx, allWelcome, lastRun] = await Promise.all([
    loadCreators(db),
    selectAll<Sub>((a, b) => db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at, action, type, price_gross').gte('subscribed_at', since).order('subscribed_at').range(a, b)),
    selectAll<Tx>((a, b) => db.from('bt_transactions').select('om_account_id, amount, type, occurred_at').gte('occurred_at', since).order('occurred_at').range(a, b)),
    selectAll<Welcome>((a, b) => db.from('bt_welcome_status').select('om_account_id, status, subscribed_at').gte('subscribed_at', since).order('subscribed_at').range(a, b)),
    db.from('bt_sync_runs').select('finished_at, status').not('finished_at', 'is', null).order('finished_at', { ascending: false }).limit(1).maybeSingle(),
  ]);

  const mine = <T extends { om_account_id: number }>(rows: T[]) => creatorFilter === null ? rows : rows.filter(r => r.om_account_id === creatorFilter);
  const inRange = (iso: string) => dayKey(iso) >= firstKey;
  // Platzhalter-Abos aus dem Webhook (action "webhook") ersetzt der nächste Sync; sie zählen nicht doppelt.
  const subs = mine(allSubs).filter(s => inRange(s.subscribed_at) && isNewSub(s) && s.action !== 'webhook');
  const txs = mine(allTx).filter(t => inRange(t.occurred_at));
  const welcome = mine(allWelcome).filter(w => inRange(w.subscribed_at));

  // Zeitachse: heute pro Stunde, sonst pro Tag
  const hourly = range === 'today';
  const buckets = hourly ? Array.from({ length: 24 }, (_, h) => h) : days;
  const labels = hourly
    ? buckets.map(h => `${h} Uhr`)
    : days.map(d => new Date(`${d}T12:00:00Z`).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }));
  const bucketOf = (iso: string) => hourly ? hourOf(iso) : dayKey(iso);
  const series = <T,>(rows: T[], at: (r: T) => string, value: (r: T) => number = () => 1) => {
    const map = new Map<string | number, number>();
    for (const r of rows) map.set(bucketOf(at(r)), (map.get(bucketOf(at(r))) ?? 0) + value(r));
    return buckets.map(b => map.get(b) ?? 0);
  };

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
  const baseParams = { range, creator: params.creator };

  return <AppShell active="dashboard" who={member.name || member.user.email || ''}>
    <div className="page-head">
      <div>
        <h1>{greeting(now)}{firstName ? `, ${firstName}` : ''}!</h1>
        <p className="muted small">Zeiten nach {APP_TZ}. Letzter Abgleich: <LocalTime iso={lastRun.data?.finished_at ?? null} withDate /></p>
      </div>
      <div className="head-actions">
        <FilterLinks base="/" param="range" current={range} params={baseParams}
          options={(['today', '7d', '30d'] as const).map(r => ({ value: r, label: RANGE_LABEL[r] }))} />
        <RefreshButton />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/" param="creator" current={params.creator ?? ''} params={baseParams}
        options={[{ value: '', label: 'Alle Creator' }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
    </div>

    {!hasData && <div className="card notice">Noch keine Daten. Klick auf „Jetzt aktualisieren“, um den ersten Abgleich mit OnlyMonsters zu starten.</div>}

    <section className="overview">
      <div className="card stat big">
        <Sparkline values={series(txs, t => t.occurred_at, t => Number(t.amount))} color="var(--teal)" />
        <strong>{money(revenue.total)}</strong><span>Gesamtumsatz</span>
      </div>
      <div className="stat-stack">
        <div className="card stat">
          <div className="stat-row"><strong>{subs.length}</strong><Sparkline values={series(subs, s => s.subscribed_at)} color="var(--teal)" /></div>
          <span>Neue Subs <small className="muted">· davon {subs.filter(isReturning).length} Rückkehrer</small></span>
        </div>
        <div className="card stat">
          <div className="stat-row"><strong>{sales.length}</strong><small className="muted">Ø {sales.length ? money(revenue.messages / sales.length) : '—'}</small></div>
          <span>Käufe (PPV)</span>
        </div>
      </div>
      <div className="card split">
        <Donut parts={[
          { name: 'Abos', value: revenue.subs, color: REV_COLOR.subs },
          { name: 'Nachrichten', value: revenue.messages, color: REV_COLOR.messages },
          { name: 'Trinkgeld', value: revenue.tips, color: REV_COLOR.tips },
          { name: 'Sonstiges', value: other, color: REV_COLOR.other },
        ]} />
        <div className="split-list">
          <div className="split-item" style={{ borderColor: REV_COLOR.subs }}><strong>{money(revenue.subs)}</strong><span>Abos</span></div>
          <div className="split-item" style={{ borderColor: REV_COLOR.messages }}><strong>{money(revenue.messages)}</strong><span>Nachrichten</span></div>
          <div className="split-item" style={{ borderColor: REV_COLOR.tips }}><strong>{money(revenue.tips)}</strong><span>Trinkgeld</span></div>
        </div>
      </div>
    </section>

    <section className="chart-grid">
      <div className="card">
        <div className="chart-head">
          <div><strong className="chart-total">{subs.length}</strong><span className="muted">Subscriptions</span></div>
          <div className="legend">{SUB_KINDS.map(k => <span key={k} title={k === 'paid' ? 'Fan hat bezahlt (auch mit Rabatt-Promo)' : k === 'trial' ? 'kostenlos über Promo/Free-Trial' : 'kostenlos ohne Promo (Free-Account)'}>
            <i style={{ background: KIND_COLOR[k] }} />{SUB_KIND_LABEL[k]} {byKind[k].length}</span>)}</div>
        </div>
        <LineChart labels={labels} series={SUB_KINDS.map(k => ({ name: SUB_KIND_LABEL[k], color: KIND_COLOR[k], values: series(byKind[k], s => s.subscribed_at) }))} />
      </div>
      <div className="card">
        <div className="chart-head">
          <div><strong className="chart-total">{money(revenue.total)}</strong><span className="muted">Umsatz</span></div>
          <div className="legend">
            <span><i style={{ background: REV_COLOR.subs }} />Abos</span>
            <span><i style={{ background: REV_COLOR.messages }} />Nachrichten</span>
            <span><i style={{ background: REV_COLOR.tips }} />Trinkgeld</span>
          </div>
        </div>
        <LineChart labels={labels} format={v => money(v)} series={[
          { name: 'Abos', color: REV_COLOR.subs, values: series(txs.filter(t => isSubscriptionPayment(t.type)), t => t.occurred_at, t => Number(t.amount)) },
          { name: 'Nachrichten', color: REV_COLOR.messages, values: series(sales, t => t.occurred_at, t => Number(t.amount)) },
          { name: 'Trinkgeld', color: REV_COLOR.tips, values: series(txs.filter(t => isTip(t.type)), t => t.occurred_at, t => Number(t.amount)) },
        ]} />
      </div>
    </section>

    <section className="card">
      <div className="chart-head">
        <h2>Vergleich pro Creator · {RANGE_LABEL[range]}</h2>
        <Link className="link" href={`/welcome${params.creator ? `?creator=${params.creator}` : ''}`}>Welcome-Message-Tracking →</Link>
      </div>
      <div className="table-wrap"><table>
        <thead><tr>
          <th>Creator</th><th className="num">Neue Subs</th><th className="num">Paid</th><th className="num">Free</th><th className="num">Trial</th><th className="num">Rückkehrer</th>
          <th className="num">Welcome beantwortet</th><th className="num">Umsatz</th><th className="num">Abos</th><th className="num">Käufe</th><th className="num">Ø Kauf</th><th className="num">Trinkgeld</th><th></th>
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
          <td><Link className="link" href={`/subs?creator=${r.creator.om_account_id}`}>Subs</Link></td>
        </tr>)}</tbody>
      </table></div>
      <p className="muted small">
        Neue Subs = Erst-Abos und Rückkehrer, ohne Verlängerungen (wie CreatorHero). Paid = Fan hat bezahlt, auch mit Rabatt-Promo. Trial = kostenlos über Promo oder Free-Trial-Link. Free = kostenlos ohne Promo.
        Welcome beantwortet: {replied} von {welcome.length} geprüften Erst-Abos.
      </p>
    </section>
  </AppShell>;
}
