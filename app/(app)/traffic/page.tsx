import { requirePage, SOCIAL_TRACKER_URL } from '@/components/app-shell';
import { FilterLinks } from '@/components/filters';
import { DateRangePicker } from '@/components/date-range';
import { LineChart } from '@/components/charts';
import { LocalTime } from '@/components/local-time';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, dayKey, pct, requestTime, selectAll } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { fmtMoney, fmtNum, fmtShortDay } from '@/lib/i18n';
import { followerHistory, preferredLinkRows, trackerSubCategory, type FollowerRow, type LinkClickRow } from '@/lib/traffic';

export const dynamic = 'force-dynamic';

// Liest die Tabellen des Social Trackers nur lesend über die Sitzung des Nutzers (RLS des Trackers).
type Account = {
  id: string; platform: string; username: string; profile_url: string | null; active: boolean;
  onlymonster_link_id: string | null; onlymonster_link_active: boolean | null;
  creator: { id: string; name: string } | null;
};
type Sub = { social_account_id: string | null; creator_id: string | null; subscribed_at: string; total_spent: number | null; subscription_price: number | null; action: string | null };
type OmLink = { external_id: string; name: string | null; clicks: number | null; subscribers: number | null; remote_active: boolean | null };
type SyncRun = { source: string; status: string; finished_at: string | null; error: string | null };

const SOURCE_LABEL: Record<string, string> = { rocketapi: 'RocketAPI (Instagram)', socialview: 'SocialView', gaml: 'GAML (Link-Klicks)', onlymonster: 'OnlyMonsters (Tracking-Links)' };
const firstLine = (s: string | null) => (s ?? '').split('\n')[0].replace(/https?:\/\/\S+/g, '').replace(/[\s@,]+$/, '').slice(0, 140);

export default async function Traffic({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('traffic'), getT(), searchParams]);
  const L = t.traffic;
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, '30d');
  const days = range.days;
  const since = range.fromIso;
  const fmt = (v: number | null | undefined) => fmtNum(t.lang, v);
  const money = (v: number) => fmtMoney(t.lang, v);
  const shortDay = (d: string) => fmtShortDay(t.lang, d);

  const db = await createClient();
  const [accountsRes, clicks, subs, followers, linksRes, runsRes] = await Promise.all([
    db.from('social_accounts').select('id, platform, username, profile_url, active, onlymonster_link_id, onlymonster_link_active, creator:creators(id, name)').order('username'),
    selectAll<LinkClickRow>(() => db.from('link_clicks').select('account_id, occurred_at, source, page_views, clicks').gte('occurred_at', since).lte('occurred_at', range.toIso).order('occurred_at'), ['id']),
    selectAll<Sub>(() => db.from('subscriptions').select('social_account_id, creator_id, subscribed_at, total_spent, subscription_price, action:raw->subscription->>action').gte('subscribed_at', since).lte('subscribed_at', range.toIso).order('subscribed_at'), ['id']),
    selectAll<FollowerRow>(() => db.from('social_metric_snapshots').select('account_id, metric_date, followers, source').not('followers', 'is', null).order('metric_date'), ['id']),
    db.from('onlymonster_tracking_links').select('external_id, name, clicks, subscribers, remote_active'),
    db.from('sync_runs').select('source, status, finished_at, error').order('started_at', { ascending: false }).limit(80),
  ]);

  const allAccounts = ((accountsRes.data ?? []) as unknown as Account[]).filter(a => a.active);
  const creators = [...new Map(allAccounts.filter(a => a.creator).map(a => [a.creator!.id, a.creator!.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const creatorFilter = creators.some(([id]) => id === params.creator) ? params.creator! : null;
  const accounts = allAccounts.filter(a => !creatorFilter || a.creator?.id === creatorFilter);
  const ids = new Set(accounts.map(a => a.id));
  const platformOf = new Map(allAccounts.map(a => [a.id, a.platform]));
  const links = new Map(((linksRes.data ?? []) as OmLink[]).map(l => [l.external_id, l]));

  const funnel = preferredLinkRows(clicks, iso => dayKey(iso)).filter(r => ids.has(r.account_id));
  const shownSubs = subs.filter(s => s.social_account_id ? ids.has(s.social_account_id) : !creatorFilter || s.creator_id === creatorFilter);
  const subsOf = (accountId?: string) => shownSubs.filter(s => !accountId || s.social_account_id === accountId);
  const count = (list: Sub[], cat: string) => list.filter(s => trackerSubCategory(s.action) === cat).length;
  const spent = (list: Sub[]) => list.reduce((sum, s) => sum + Number(s.total_spent ?? s.subscription_price ?? 0), 0);
  const sumOf = (rows: typeof funnel, key: 'page_views' | 'clicks') => {
    const known = rows.map(r => r[key]).filter((v): v is number => v !== null);
    return known.length ? known.reduce((s, v) => s + v, 0) : null;
  };
  const history = followerHistory(followers, id => platformOf.get(id));

  const totals = { opens: sumOf(funnel, 'page_views'), clicks: sumOf(funnel, 'clicks'), newSubs: count(shownSubs, 'new'), returning: count(shownSubs, 'returning'), spent: spent(shownSubs) };
  const byDay = new Map(days.map(d => [d, { opens: 0, clicks: 0, subs: 0 }]));
  for (const r of funnel) { const day = byDay.get(r.day); if (day) { day.opens += r.page_views ?? 0; day.clicks += r.clicks ?? 0; } }
  for (const s of shownSubs) { const day = trackerSubCategory(s.action) === 'new' ? byDay.get(dayKey(s.subscribed_at)) : undefined; if (day) day.subs++; }
  const daily = [...byDay.values()];

  const rows = accounts.map(a => {
    const f = funnel.filter(r => r.account_id === a.id);
    const list = subsOf(a.id);
    const h = history.get(a.id) ?? [];
    const latest = h.at(-1) ?? null;
    const startOfRange = h.filter(x => x.day < days[0]).at(-1) ?? h.find(x => x.day >= days[0]) ?? null;
    return {
      a, opens: sumOf(f, 'page_views'), clicks: sumOf(f, 'clicks'), newSubs: count(list, 'new'), returning: count(list, 'returning'), spent: spent(list),
      followers: latest, followerChange: latest && startOfRange && latest.day >= days[0] && startOfRange !== latest ? latest.followers - startOfRange.followers : null,
      link: a.onlymonster_link_id ? links.get(a.onlymonster_link_id) : undefined,
    };
  }).sort((x, y) => y.newSubs - x.newSubs || (y.clicks ?? 0) - (x.clicks ?? 0));

  // Zustand der Tracker-Quellen: letzter erfolgreicher Lauf und letzter Fehler
  const runs = (runsRes.data ?? []) as SyncRun[];
  const sources = ['rocketapi', 'gaml', 'onlymonster', 'socialview'].map(source => {
    const mine = runs.filter(r => r.source === source && r.finished_at);
    const last = mine[0];
    const lastOk = mine.find(r => r.status === 'success');
    return { source, last, lastOk };
  }).filter(s => s.last);
  const latestFollowerDay = [...history.values()].map(h => h.at(-1)?.day ?? '').sort().at(-1) || null;
  const noAccess = allAccounts.length === 0 && !accountsRes.error;
  const baseParams = { ...rangeQuery(range), creator: creatorFilter ?? undefined };

  return <>
    <div className="page-head">
      <div>
        <h1>{L.title}</h1>
        <p className="muted small">{L.intro(APP_TZ)} <a className="link" href={SOCIAL_TRACKER_URL} target="_blank" rel="noopener noreferrer">Social Tracker ↗</a>.</p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/traffic" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={dayKey(now)} lang={t.lang} />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/traffic" param="creator" current={creatorFilter ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(([id, name]) => ({ value: id, label: name }))]} />
    </div>

    {accountsRes.error && <div className="card notice">{L.readError} {accountsRes.error.message}</div>}
    {noAccess && <div className="card notice">{L.noAccess}</div>}

    <section className="kpis">
      <div className="kpi"><span>{L.opens}</span><strong>{fmt(totals.opens)}</strong><small>{L.opensHint}</small></div>
      <div className="kpi"><span>{L.clicks}</span><strong>{fmt(totals.clicks)}</strong><small>{totals.opens && totals.clicks != null ? L.clicksOf(pct(totals.clicks, totals.opens)) : L.clicksSrc}</small></div>
      <div className="kpi"><span>{L.subs}</span><strong>{totals.newSubs}</strong><small>{L.subsHint(totals.returning, totals.clicks ? pct(totals.newSubs, totals.clicks) : '—')}</small></div>
      <div className="kpi"><span>{L.spent}</span><strong>{money(totals.spent)}</strong><small>{L.spentHint}</small></div>
    </section>

    <section className="chart-grid">
      <div className="card">
        <div className="chart-head"><h2>{L.opensClicks}</h2>
          <div className="legend"><span><i style={{ background: 'var(--teal)' }} />{L.views}</span><span><i style={{ background: 'var(--accent)' }} />{L.clicksShort}</span></div></div>
        <LineChart labels={days.map(shortDay)} format={v => fmt(Math.round(v))}
          series={[{ name: L.views, color: 'var(--teal)', values: daily.map(d => d.opens) }, { name: L.clicksShort, color: 'var(--accent)', values: daily.map(d => d.clicks) }]} />
      </div>
      <div className="card">
        <div className="chart-head"><h2>{L.subsChart}</h2>
          <div className="legend"><span><i style={{ background: 'var(--pink)' }} />{L.newSubs}</span></div></div>
        <LineChart labels={days.map(shortDay)} format={v => fmt(Math.round(v))}
          series={[{ name: L.newSubs, color: 'var(--pink)', values: daily.map(d => d.subs) }]} />
      </div>
    </section>

    <section className="card">
      <h2>{L.perAccount}</h2>
      <div className="table-wrap"><table>
        <thead><tr>
          <th>{L.cols.account}</th><th>{L.cols.creator}</th><th className="num">{L.cols.followers}</th><th className="num">{L.cols.change}</th>
          <th className="num">{L.cols.opens}</th><th className="num">{L.cols.clicks}</th><th className="num">{L.cols.newSubs}</th><th className="num">{L.cols.returning}</th>
          <th className="num">{L.cols.conv}</th><th className="num">{L.cols.spent}</th><th>{L.cols.link}</th>
        </tr></thead>
        <tbody>{rows.map(r => <tr key={r.a.id}>
          <td><strong>{r.a.profile_url ? <a className="link" href={r.a.profile_url} target="_blank" rel="noopener noreferrer">@{r.a.username}</a> : `@${r.a.username}`}</strong>
            <div className="muted small">{r.a.platform.charAt(0) + r.a.platform.slice(1).toLowerCase()}</div></td>
          <td>{r.a.creator?.name ?? '—'}</td>
          <td className="num">{fmt(r.followers?.followers)}{r.followers && <div className="muted small">{L.asOf} {shortDay(r.followers.day)}</div>}</td>
          <td className="num">{r.followerChange == null ? '—' : `${r.followerChange > 0 ? '+' : ''}${fmt(r.followerChange)}`}</td>
          <td className="num">{fmt(r.opens)}</td>
          <td className="num">{fmt(r.clicks)}</td>
          <td className="num">{r.a.onlymonster_link_id ? r.newSubs : '—'}</td>
          <td className="num">{r.a.onlymonster_link_id ? r.returning : '—'}</td>
          <td className="num">{r.a.onlymonster_link_id && r.clicks ? pct(r.newSubs, r.clicks) : '—'}</td>
          <td className="num">{r.a.onlymonster_link_id ? money(r.spent) : '—'}</td>
          <td>{r.link ? <>{r.link.name ?? r.link.external_id}<div className="muted small">{L.totalLink(fmt(r.link.clicks), fmt(r.link.subscribers))}{r.a.onlymonster_link_active === false ? L.inactive : ''}</div></> : <span className="muted">{L.notLinked}</span>}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="muted small">{L.footnote}</p>
    </section>

    <section className="card">
      <h2>{L.sources}</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>{L.srcCols.source}</th><th>{L.srcCols.last}</th><th>{L.srcCols.status}</th><th>{L.srcCols.lastOk}</th><th>{L.srcCols.note}</th></tr></thead>
        <tbody>{sources.map(s => <tr key={s.source}>
          <td><strong>{SOURCE_LABEL[s.source] ?? s.source}</strong></td>
          <td><LocalTime lang={t.lang} iso={s.last!.finished_at} withDate /></td>
          <td><span className={`pill ${s.last!.status === 'success' ? 'replied' : s.last!.status === 'partial' ? 'seen' : 'unseen'}`}>{s.last!.status === 'success' ? L.ok : s.last!.status === 'partial' ? L.partial : L.failed}</span></td>
          <td>{s.lastOk ? <LocalTime lang={t.lang} iso={s.lastOk.finished_at} withDate /> : '—'}</td>
          <td className="muted small">{s.last!.status === 'success' ? '' : firstLine(s.last!.error)}</td>
        </tr>)}</tbody>
      </table></div>
      {latestFollowerDay && <p className="muted small">{L.latestFollowers(shortDay(latestFollowerDay))}</p>}
    </section>
  </>;
}
