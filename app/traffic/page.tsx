import { AppShell, requireMemberOrRedirect, SOCIAL_TRACKER_URL } from '@/components/app-shell';
import { FilterLinks } from '@/components/filters';
import { LineChart } from '@/components/charts';
import { LocalTime } from '@/components/local-time';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, dayKey, lastDays, money, pct, selectAll } from '@/lib/data';
import { dayStartUtc } from '@/lib/time';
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

const RANGES = [{ value: '7', label: '7 Tage' }, { value: '30', label: '30 Tage' }, { value: '90', label: '90 Tage' }];
const SOURCE_LABEL: Record<string, string> = { rocketapi: 'RocketAPI (Instagram)', socialview: 'SocialView', gaml: 'GAML (Link-Klicks)', onlymonster: 'OnlyMonsters (Tracking-Links)' };
const fmt = (v: number | null | undefined) => v == null ? '—' : new Intl.NumberFormat('de-DE').format(v);
const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
const firstLine = (s: string | null) => (s ?? '').split('\n')[0].replace(/https?:\/\/\S+/g, '').replace(/[\s@,]+$/, '').slice(0, 140);

export default async function Traffic({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const member = await requireMemberOrRedirect();
  const params = await searchParams;
  const range = RANGES.some(r => r.value === params.range) ? Number(params.range) : 30;
  const days = lastDays(range);
  const since = dayStartUtc(days[0], APP_TZ).toISOString();

  const db = await createClient();
  const [accountsRes, clicks, subs, followers, linksRes, runsRes] = await Promise.all([
    db.from('social_accounts').select('id, platform, username, profile_url, active, onlymonster_link_id, onlymonster_link_active, creator:creators(id, name)').order('username'),
    selectAll<LinkClickRow>((a, b) => db.from('link_clicks').select('account_id, occurred_at, source, page_views, clicks').gte('occurred_at', since).order('occurred_at').range(a, b)),
    selectAll<Sub>((a, b) => db.from('subscriptions').select('social_account_id, creator_id, subscribed_at, total_spent, subscription_price, action:raw->subscription->>action').gte('subscribed_at', since).order('subscribed_at').range(a, b)),
    selectAll<FollowerRow>((a, b) => db.from('social_metric_snapshots').select('account_id, metric_date, followers, source').not('followers', 'is', null).order('metric_date').range(a, b)),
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
  const daily = days.map(d => ({
    opens: funnel.filter(r => r.day === d).reduce((s, r) => s + (r.page_views ?? 0), 0),
    clicks: funnel.filter(r => r.day === d).reduce((s, r) => s + (r.clicks ?? 0), 0),
    subs: shownSubs.filter(s => dayKey(s.subscribed_at) === d && trackerSubCategory(s.action) === 'new').length,
  }));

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
  const baseParams = { range: String(range), creator: creatorFilter ?? undefined };

  return <AppShell active="traffic" who={member.name || member.user.email || ''}>
    <div className="page-head">
      <div>
        <h1>Social Media</h1>
        <p className="muted small">Daten aus dem Social Tracker, Tage nach {APP_TZ}. Pflege der Accounts und Reel-Details im <a className="link" href={SOCIAL_TRACKER_URL} target="_blank" rel="noopener noreferrer">Social Tracker ↗</a>.</p>
      </div>
      <div className="head-actions">
        <FilterLinks base="/traffic" param="range" current={String(range)} params={baseParams} options={RANGES} />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/traffic" param="creator" current={creatorFilter ?? ''} params={baseParams}
        options={[{ value: '', label: 'Alle Creator' }, ...creators.map(([id, name]) => ({ value: id, label: name }))]} />
    </div>

    {accountsRes.error && <div className="card notice">Social-Tracker-Daten nicht lesbar: {accountsRes.error.message}</div>}
    {noAccess && <div className="card notice">Keine Social-Accounts sichtbar. Der Social Tracker zeigt Daten nur für E-Mails auf seiner Team-Liste; deine E-Mail muss dort eingetragen sein.</div>}

    <section className="kpis">
      <div className="kpi"><span>Link-Aufrufe</span><strong>{fmt(totals.opens)}</strong><small>Besuche der Link-Seite</small></div>
      <div className="kpi"><span>Klicks zu OnlyFans</span><strong>{fmt(totals.clicks)}</strong><small>{totals.opens && totals.clicks != null ? `${pct(totals.clicks, totals.opens)} der Aufrufe` : 'aus GAML bzw. OnlyMonsters'}</small></div>
      <div className="kpi"><span>Neue Subs über Links</span><strong>{totals.newSubs}</strong><small>{totals.returning} Rückkehrer · {totals.clicks ? `${pct(totals.newSubs, totals.clicks)} der Klicks` : '—'}</small></div>
      <div className="kpi"><span>Umsatz dieser Fans</span><strong>{money(totals.spent)}</strong><small>bisher ausgegeben, laut OnlyMonsters</small></div>
    </section>

    <section className="chart-grid">
      <div className="card">
        <div className="chart-head"><h2>Aufrufe und Klicks pro Tag</h2>
          <div className="legend"><span><i style={{ background: 'var(--teal)' }} />Aufrufe</span><span><i style={{ background: 'var(--accent)' }} />Klicks</span></div></div>
        <LineChart labels={days.map(shortDay)} format={v => fmt(Math.round(v))}
          series={[{ name: 'Aufrufe', color: 'var(--teal)', values: daily.map(d => d.opens) }, { name: 'Klicks', color: 'var(--accent)', values: daily.map(d => d.clicks) }]} />
      </div>
      <div className="card">
        <div className="chart-head"><h2>Neue Subs über Tracking-Links</h2>
          <div className="legend"><span><i style={{ background: 'var(--pink)' }} />Neue Subs</span></div></div>
        <LineChart labels={days.map(shortDay)} format={v => fmt(Math.round(v))}
          series={[{ name: 'Neue Subs', color: 'var(--pink)', values: daily.map(d => d.subs) }]} />
      </div>
    </section>

    <section className="card">
      <h2>Pro Account</h2>
      <div className="table-wrap"><table>
        <thead><tr>
          <th>Account</th><th>Creator</th><th className="num">Follower</th><th className="num">Veränderung</th>
          <th className="num">Aufrufe</th><th className="num">Klicks</th><th className="num">Neue Subs</th><th className="num">Rückkehrer</th>
          <th className="num">Klick → Sub</th><th className="num">Umsatz Fans</th><th>OM-Tracking-Link</th>
        </tr></thead>
        <tbody>{rows.map(r => <tr key={r.a.id}>
          <td><strong>{r.a.profile_url ? <a className="link" href={r.a.profile_url} target="_blank" rel="noopener noreferrer">@{r.a.username}</a> : `@${r.a.username}`}</strong>
            <div className="muted small">{r.a.platform.charAt(0) + r.a.platform.slice(1).toLowerCase()}</div></td>
          <td>{r.a.creator?.name ?? '—'}</td>
          <td className="num">{fmt(r.followers?.followers)}{r.followers && <div className="muted small">Stand {shortDay(r.followers.day)}</div>}</td>
          <td className="num">{r.followerChange == null ? '—' : `${r.followerChange > 0 ? '+' : ''}${fmt(r.followerChange)}`}</td>
          <td className="num">{fmt(r.opens)}</td>
          <td className="num">{fmt(r.clicks)}</td>
          <td className="num">{r.a.onlymonster_link_id ? r.newSubs : '—'}</td>
          <td className="num">{r.a.onlymonster_link_id ? r.returning : '—'}</td>
          <td className="num">{r.a.onlymonster_link_id && r.clicks ? pct(r.newSubs, r.clicks) : '—'}</td>
          <td className="num">{r.a.onlymonster_link_id ? money(r.spent) : '—'}</td>
          <td>{r.link ? <>{r.link.name ?? r.link.external_id}<div className="muted small">gesamt {fmt(r.link.clicks)} Klicks · {fmt(r.link.subscribers)} Subs{r.a.onlymonster_link_active === false ? ' · inaktiv' : ''}</div></> : <span className="muted">nicht verknüpft</span>}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="muted small">Aufrufe und Klicks: GAML hat Vorrang; ohne GAML zählen Safari-Redirect (Aufrufe) und OnlyMonsters (Klicks), nichts wird doppelt addiert.
        Subs: Abos über den OnlyMonsters-Tracking-Link des Accounts, „Neue Subs“ = Erst-Abo, „Rückkehrer“ = erneutes Abo. Follower bei Instagram nur aus RocketAPI.
        Accounts ohne verknüpften Tracking-Link zeigen bei Subs „—“.</p>
    </section>

    <section className="card">
      <h2>Datenquellen des Social Trackers</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>Quelle</th><th>Letzter Lauf</th><th>Status</th><th>Letzter Erfolg</th><th>Hinweis</th></tr></thead>
        <tbody>{sources.map(s => <tr key={s.source}>
          <td><strong>{SOURCE_LABEL[s.source] ?? s.source}</strong></td>
          <td><LocalTime iso={s.last!.finished_at} withDate /></td>
          <td><span className={`pill ${s.last!.status === 'success' ? 'replied' : s.last!.status === 'partial' ? 'seen' : 'unseen'}`}>{s.last!.status === 'success' ? 'ok' : s.last!.status === 'partial' ? 'teilweise' : 'Fehler'}</span></td>
          <td>{s.lastOk ? <LocalTime iso={s.lastOk.finished_at} withDate /> : '—'}</td>
          <td className="muted small">{s.last!.status === 'success' ? '' : firstLine(s.last!.error)}</td>
        </tr>)}</tbody>
      </table></div>
      {latestFollowerDay && <p className="muted small">Neueste Follower-Zahl vom {shortDay(latestFollowerDay)}</p>}
    </section>
  </AppShell>;
}
