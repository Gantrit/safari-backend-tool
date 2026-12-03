import Link from 'next/link';
import { AppShell, requireMemberOrRedirect } from '@/components/app-shell';
import { FilterLinks } from '@/components/filters';
import { RefreshButton } from '@/components/refresh-button';
import { LocalTime } from '@/components/local-time';
import { createClient } from '@/lib/supabase/server';
import {
  APP_TZ, RANGE_DAYS, RANGE_LABEL, requestTime, creatorLabel, dayKey, isSale, isTip, lastDays, loadCreators, money, parseRange, pct, selectAll,
} from '@/lib/data';

export const dynamic = 'force-dynamic';

type Sub = { om_account_id: number; fan_id: string; subscribed_at: string; action: string | null };
type Tx = { om_account_id: number; amount: number; type: string | null; occurred_at: string };
type Welcome = { om_account_id: number; status: string; subscribed_at: string };

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const member = await requireMemberOrRedirect();
  const params = await searchParams;
  const range = parseRange(params.range);
  const days = lastDays(RANGE_DAYS[range]);
  const chartDays = lastDays(range === '30d' ? 30 : 14);
  const firstKey = days[0];
  // großzügig laden, dann nach Kalendertag in APP_TZ filtern
  const since = new Date(requestTime() - (Math.max(RANGE_DAYS[range], chartDays.length) + 1) * 86400_000).toISOString();

  const db = await createClient();
  const [creators, subs, txs, welcome, lastRun] = await Promise.all([
    loadCreators(db),
    selectAll<Sub>((a, b) => db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at, action').gte('subscribed_at', since).order('subscribed_at').range(a, b)),
    selectAll<Tx>((a, b) => db.from('bt_transactions').select('om_account_id, amount, type, occurred_at').gte('occurred_at', since).order('occurred_at').range(a, b)),
    selectAll<Welcome>((a, b) => db.from('bt_welcome_status').select('om_account_id, status, subscribed_at').gte('subscribed_at', since).order('subscribed_at').range(a, b)),
    db.from('bt_sync_runs').select('finished_at, status').not('finished_at', 'is', null).order('finished_at', { ascending: false }).limit(1).maybeSingle(),
  ]);

  const inRange = (iso: string) => dayKey(iso) >= firstKey;
  const rangeSubs = subs.filter(s => inRange(s.subscribed_at));
  const rangeTx = txs.filter(t => inRange(t.occurred_at));
  const rangeWelcome = welcome.filter(w => inRange(w.subscribed_at));

  const perCreator = creators.map(c => {
    const s = rangeSubs.filter(x => x.om_account_id === c.om_account_id);
    const t = rangeTx.filter(x => x.om_account_id === c.om_account_id);
    const w = rangeWelcome.filter(x => x.om_account_id === c.om_account_id);
    const sales = t.filter(x => isSale(x.type));
    return {
      creator: c,
      subs: new Set(s.filter(x => x.action !== 'return').map(x => x.fan_id)).size,
      returning: new Set(s.filter(x => x.action === 'return').map(x => x.fan_id)).size,
      revenue: t.reduce((sum, x) => sum + Number(x.amount), 0),
      sales: sales.length,
      salesRevenue: sales.reduce((sum, x) => sum + Number(x.amount), 0),
      tips: t.filter(x => isTip(x.type)).reduce((sum, x) => sum + Number(x.amount), 0),
      welcomeChecked: w.length,
      replied: w.filter(x => x.status === 'replied').length,
      ignored: w.filter(x => x.status === 'seen').length,
      unseen: w.filter(x => x.status === 'unseen').length,
    };
  }).sort((a, b) => b.revenue - a.revenue);

  const total = perCreator.reduce((acc, r) => ({
    subs: acc.subs + r.subs, returning: acc.returning + r.returning, revenue: acc.revenue + r.revenue, sales: acc.sales + r.sales, salesRevenue: acc.salesRevenue + r.salesRevenue,
    tips: acc.tips + r.tips, welcomeChecked: acc.welcomeChecked + r.welcomeChecked, replied: acc.replied + r.replied,
  }), { subs: 0, returning: 0, revenue: 0, sales: 0, salesRevenue: 0, tips: 0, welcomeChecked: 0, replied: 0 });

  const daily = chartDays.map(day => ({
    day,
    subs: subs.filter(s => s.action !== 'return' && dayKey(s.subscribed_at) === day).length,
    revenue: txs.filter(t => dayKey(t.occurred_at) === day).reduce((sum, t) => sum + Number(t.amount), 0),
    sales: txs.filter(t => dayKey(t.occurred_at) === day && isSale(t.type)).length,
  }));
  const maxRevenue = Math.max(1, ...daily.map(d => d.revenue));
  const hasData = creators.length > 0;

  return <AppShell active="dashboard" who={member.name || member.user.email || ''}>
    <div className="page-head">
      <div>
        <h1>Dashboard</h1>
        <p className="muted small">Tage nach {APP_TZ}. Letzter Abgleich: <LocalTime iso={lastRun.data?.finished_at ?? null} withDate /></p>
      </div>
      <div className="head-actions">
        <FilterLinks base="/" param="range" current={range} params={params}
          options={(['today', '7d', '30d'] as const).map(r => ({ value: r, label: RANGE_LABEL[r] }))} />
        <RefreshButton />
      </div>
    </div>

    {!hasData && <div className="card notice">Noch keine Daten. Klick auf „Jetzt aktualisieren“, um den ersten Abgleich mit OnlyMonsters zu starten.</div>}

    <section className="kpis">
      <div className="kpi"><span>Neue Subs</span><strong>{total.subs}</strong><small>+ {total.returning} Rückkehrer</small></div>
      <div className="kpi"><span>Umsatz</span><strong>{money(total.revenue)}</strong></div>
      <div className="kpi"><span>Sales (PPV)</span><strong>{total.sales}</strong><small>Ø {total.sales ? money(total.salesRevenue / total.sales) : '—'}</small></div>
      <div className="kpi"><span>Trinkgeld</span><strong>{money(total.tips)}</strong></div>
      <div className="kpi"><span>Antwort auf Welcome</span><strong>{pct(total.replied, total.welcomeChecked)}</strong><small>{total.replied} von {total.welcomeChecked}</small></div>
    </section>

    <section className="card">
      <h2>Pro Creator · {RANGE_LABEL[range]}</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>Creator</th><th className="num">Neue Subs</th><th className="num">Rückkehrer</th><th className="num">Beantwortet</th><th className="num">Gesehen, ignoriert</th><th className="num">Nicht gesehen</th><th className="num">Umsatz</th><th className="num">Sales</th><th className="num">Ø Sale</th><th className="num">Trinkgeld</th><th></th></tr></thead>
        <tbody>{perCreator.map(r => <tr key={r.creator.om_account_id}>
          <td><strong>{creatorLabel(r.creator)}</strong><div className="muted small">@{r.creator.username}</div></td>
          <td className="num">{r.subs}</td>
          <td className="num">{r.returning}</td>
          <td className="num">{r.replied} <span className="muted small">{pct(r.replied, r.welcomeChecked)}</span></td>
          <td className="num">{r.ignored}</td>
          <td className="num">{r.unseen}</td>
          <td className="num">{money(r.revenue)}</td>
          <td className="num">{r.sales}</td>
          <td className="num">{r.sales ? money(r.salesRevenue / r.sales) : '—'}</td>
          <td className="num">{money(r.tips)}</td>
          <td><Link className="link" href={`/subs?creator=${r.creator.om_account_id}`}>Subs ansehen</Link></td>
        </tr>)}</tbody>
      </table></div>
    </section>

    <section className="card">
      <h2>Verlauf pro Tag</h2>
      <div className="table-wrap"><table className="daily">
        <thead><tr><th>Tag</th><th className="num">Neue Subs</th><th className="num">Sales</th><th className="num">Umsatz</th><th className="bar-col"></th></tr></thead>
        <tbody>{[...daily].reverse().map(d => <tr key={d.day}>
          <td>{new Date(`${d.day}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}</td>
          <td className="num">{d.subs}</td>
          <td className="num">{d.sales}</td>
          <td className="num">{money(d.revenue)}</td>
          <td className="bar-col"><div className="bar" style={{ width: `${(d.revenue / maxRevenue) * 100}%` }} /></td>
        </tr>)}</tbody>
      </table></div>
      <p className="muted small">Umsatz = Summe aller OnlyMonsters-Transaktionen (Abos, PPV, Trinkgeld). Sales = gekaufte Nachrichten und Posts.</p>
    </section>
  </AppShell>;
}
