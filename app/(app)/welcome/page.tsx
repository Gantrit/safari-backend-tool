import Link from 'next/link';
import { requirePage } from '@/components/app-shell';
import { FilterLinks } from '@/components/filters';
import { accountParam, hrefWith } from '@/lib/url';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { LocalTime } from '@/components/local-time';
import { Funnel, LineChart } from '@/components/charts';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, creatorLabel, dayKey, loadCreators, pct, requestTime, selectAll, timeAxis } from '@/lib/data';
import { addDays, resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { fmtNum, fmtWeekday } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

type Snapshot = {
  om_account_id: number; campaign_id: string; status: string | null; campaign_created_at: string | null; taken_at: string;
  targeted: number | null; sent: number | null; replied: number | null;
};
type Sub = { om_account_id: number; fan_id: string; subscribed_at: string };
type Welcome = { om_account_id: number; fan_id: string; status: string; subscribed_at: string };

export default async function WelcomeTracking({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('welcome'), getT(), searchParams]);
  const L = t.welcome;
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, '7d');
  const creatorFilter = accountParam(params.creator);
  const num = (v: number | null | undefined) => fmtNum(t.lang, v);

  const db = await createClient();
  const byCreator = <Q,>(q: Q): Q => creatorFilter === null ? q : (q as unknown as { eq: (c: string, v: number) => Q }).eq('om_account_id', creatorFilter);
  const snapSince = new Date(Date.parse(range.fromIso) - 2 * 86400_000).toISOString();
  const [creators, snaps, subs, welcome] = await Promise.all([
    loadCreators(db),
    selectAll<Snapshot>(() => byCreator(db.from('bt_auto_message_snapshots')
      .select('om_account_id, campaign_id, status, campaign_created_at, taken_at, targeted, sent, replied')
      .gte('taken_at', snapSince)).order('taken_at'), ['id']),
    selectAll<Sub>(() => byCreator(db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at')
      .gte('subscribed_at', range.fromIso).lte('subscribed_at', range.toIso).eq('action', 'subscribe')).order('subscribed_at'), ['id']),
    selectAll<Welcome>(() => byCreator(db.from('bt_welcome_status').select('om_account_id, fan_id, status, subscribed_at')
      .gte('subscribed_at', range.fromIso).lte('subscribed_at', range.toIso)), ['om_account_id', 'fan_id']),
  ]);
  const shownCreators = creators.filter(c => creatorFilter === null || c.om_account_id === creatorFilter);

  // --- Zahlen von OnlyMonsters: Summen seit Kampagnenstart, pro Tag als Differenz ---
  const latestByCampaign = new Map<string, Snapshot>();
  for (const s of snaps) latestByCampaign.set(`${s.om_account_id}:${s.campaign_id}`, s);
  const current = [...latestByCampaign.values()];
  const lastOfDay = new Map<string, Snapshot>();
  for (const s of snaps) lastOfDay.set(`${s.om_account_id}:${s.campaign_id}:${dayKey(s.taken_at)}`, s);
  const campaignKeys = [...latestByCampaign.keys()];
  const omDay = (day: string, accountId?: number) => {
    let sent = 0, replied = 0, known = false;
    for (const key of campaignKeys) {
      if (accountId !== undefined && !key.startsWith(`${accountId}:`)) continue;
      const end = lastOfDay.get(`${key}:${day}`);
      const start = lastOfDay.get(`${key}:${addDays(day, -1)}`);
      if (!end || !start) continue;
      known = true;
      sent += Math.max(0, (end.sent ?? 0) - (start.sent ?? 0));
      replied += Math.max(0, (end.replied ?? 0) - (start.replied ?? 0));
    }
    return { sent: known ? sent : null, replied: known ? replied : null };
  };
  const omRange = (accountId?: number) => range.days.reduce<{ sent: number | null; replied: number | null }>((acc, d) => {
    const x = omDay(d, accountId);
    return x.sent == null ? acc : { sent: (acc.sent ?? 0) + x.sent, replied: (acc.replied ?? 0) + (x.replied ?? 0) };
  }, { sent: null, replied: null });
  const omSince = current.reduce((a, c) => ({ sent: a.sent + (c.sent ?? 0), replied: a.replied + (c.replied ?? 0) }), { sent: 0, replied: 0 });

  // --- Eigene Auswertung je Erst-Abo (aus den Chats) ---
  const statusByFan = new Map(welcome.map(w => [`${w.om_account_id}:${w.fan_id}`, w]));
  const rows = subs.map(s => {
    const w = statusByFan.get(`${s.om_account_id}:${s.fan_id}`);
    const match = w && Math.abs(Date.parse(w.subscribed_at) - Date.parse(s.subscribed_at)) <= 3600_000 ? w.status : null;
    return { ...s, status: match };
  });
  const tally = (list: typeof rows) => {
    const checked = list.filter(r => r.status);
    const c = (st: string) => checked.filter(r => r.status === st).length;
    const noMessage = c('no_message');
    return { subs: list.length, checked: checked.length, sent: checked.length - noMessage, replied: c('replied'), seen: c('seen'), unseen: c('unseen'), noMessage };
  };
  const total = tally(rows);
  const rate = (part: number, whole: number) => whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

  const { labels, series } = timeAxis(range, t);
  const checkedRows = rows.filter(r => r.status);
  const rowsByDay = new Map<string, typeof rows>(range.days.map(d => [d, []]));
  for (const r of rows) rowsByDay.get(dayKey(r.subscribed_at))?.push(r);
  const daily = [...rowsByDay].map(([day, list]) => ({ day, ...tally(list), om: omDay(day) }));
  const perCreator = shownCreators.map(c => ({ c, ...tally(rows.filter(r => r.om_account_id === c.om_account_id)), om: omRange(c.om_account_id) }))
    .sort((a, b) => b.subs - a.subs);

  const baseParams = { ...rangeQuery(range), creator: creatorFilter?.toString() };

  return <>
    <div className="page-head">
      <div>
        <h1>{L.title}</h1>
        <p className="muted small">{L.intro}</p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/welcome" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={dayKey(now)} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/welcome" param="creator" current={creatorFilter?.toString() ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
    </div>

    <section className="two-col">
      <div className="card">
        <h2>{L.funnelTitle}</h2>
        <Funnel ofPrev={t.common.ofPrev} ofFirst={t.common.ofFirst} format={v => num(v)} steps={[
          { label: L.stepSubs, hint: `${L.stepSubsHint} (${total.checked} / ${total.subs})`, value: total.checked, color: 'var(--blue)' },
          { label: L.stepSent, hint: L.stepSentHint, value: total.sent, color: 'var(--violet)' },
          { label: L.stepSeen, hint: L.stepSeenHint, value: total.seen + total.replied, color: 'var(--amber)' },
          { label: L.stepReplied, hint: L.stepRepliedHint, value: total.replied, color: 'var(--green)' },
        ]} />
      </div>
      <div className="card">
        <div className="kpis" style={{ marginBottom: 0 }}>
          <div className="kpi"><span>{L.cols.rate}</span><strong>{pct(total.replied, total.checked)}</strong><small>{total.replied} / {total.checked}</small></div>
          <div className="kpi"><span>{L.cols.omRate}</span><strong>{omRange().sent ? pct(omRange().replied ?? 0, omRange().sent!) : '—'}</strong><small>{t.range.labels[range.key]}</small></div>
          <div className="kpi"><span>{L.omRate}</span><strong>{pct(omSince.replied, omSince.sent)}</strong><small>{L.omRateHint}</small></div>
          <div className="kpi"><span>{L.cols.unseen}</span><strong>{total.unseen}</strong><small>{pct(total.unseen, total.sent)}</small></div>
        </div>
      </div>
    </section>

    <section className="card">
      <h2>{L.chartTitle}</h2>
      {range.hourly
        ? <LineChart width={1200} height={240} labels={labels} series={[
          { name: L.stepSubs, color: 'var(--blue)', values: series(checkedRows, r => r.subscribed_at) },
          { name: L.stepReplied, color: 'var(--green)', values: series(checkedRows.filter(r => r.status === 'replied'), r => r.subscribed_at) },
        ]} />
        : <LineChart width={1200} height={240} labels={labels} format={v => `${Math.round(v)} %`} series={[
          { name: L.ownLine, color: 'var(--accent)', values: daily.map(d => rate(d.replied, d.checked)) },
          { name: L.omLine, color: 'var(--teal)', values: daily.map(d => d.om.sent ? rate(d.om.replied ?? 0, d.om.sent) : 0) },
        ]} />}
      <div className="legend">{range.hourly
        ? <><span><i style={{ background: 'var(--blue)' }} />{L.stepSubs}</span><span><i style={{ background: 'var(--green)' }} />{L.stepReplied}</span></>
        : <><span><i style={{ background: 'var(--accent)' }} />{L.ownLine}</span><span><i style={{ background: 'var(--teal)' }} />{L.omLine}</span></>}</div>
    </section>

    <section className="card">
      <h2>{L.perCreator}</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>{L.cols.creator}</th><th className="num">{L.cols.subs}</th><th className="num">{L.cols.sent}</th><th className="num">{L.cols.unseen}</th>
          <th className="num">{L.cols.seen}</th><th className="num">{L.cols.replied}</th><th className="num">{L.cols.rate}</th><th className="num">{L.cols.omRate}</th></tr></thead>
        <tbody>{perCreator.map(r => <tr key={r.c.om_account_id}>
          <td><strong>{creatorLabel(r.c)}</strong></td>
          <td className="num">{r.subs} {r.checked < r.subs && <span className="muted small">({r.checked} {L.cols.checked.toLowerCase()})</span>}</td>
          <td className="num">{r.sent}</td><td className="num">{r.unseen}</td><td className="num">{r.seen}</td><td className="num">{r.replied}</td>
          <td className="num"><strong>{pct(r.replied, r.checked)}</strong></td>
          <td className="num">{r.om.sent ? pct(r.om.replied ?? 0, r.om.sent) : '—'}</td>
        </tr>)}</tbody>
      </table></div>
    </section>

    {range.days.length > 1 && <details className="card">
      <summary><h2>{L.daily}</h2></summary>
      <div className="table-wrap"><table>
        <thead><tr>
          <th>{L.day}</th><th className="num">{L.cols.subs}</th><th className="num">{L.cols.checked}</th><th className="num">{L.cols.replied}</th><th className="num">{L.cols.seen}</th>
          <th className="num">{L.cols.unseen}</th><th className="num">{L.cols.noMessage}</th><th className="num">{L.cols.rate}</th>
          <th className="num">{L.omSent}</th><th className="num">{L.omReplied}</th><th className="num">{L.omRateCol}</th>
        </tr></thead>
        <tbody>{[...daily].reverse().map(d => <tr key={d.day}>
          <td>{fmtWeekday(t.lang, d.day)}</td>
          <td className="num">{d.subs}</td><td className="num">{d.checked}</td><td className="num">{d.replied}</td><td className="num">{d.seen}</td>
          <td className="num">{d.unseen}</td><td className="num">{d.noMessage}</td>
          <td className="num"><strong>{pct(d.replied, d.checked)}</strong></td>
          <td className="num">{num(d.om.sent)}</td><td className="num">{num(d.om.replied)}</td>
          <td className="num">{d.om.sent ? pct(d.om.replied ?? 0, d.om.sent) : '—'}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="muted small">{L.footnote}</p>
    </details>}

    <details className="card">
      <summary><h2>{L.campaigns}</h2></summary>
      {current.length === 0
        ? <p className="muted">{L.noSnapshot}</p>
        : <div className="table-wrap"><table>
          <thead><tr><th>{L.campCols.creator}</th><th>{L.campCols.status}</th><th>{L.campCols.since}</th><th className="num">{L.campCols.targeted}</th><th className="num">{L.campCols.sent}</th><th className="num">{L.campCols.replied}</th><th className="num">{L.campCols.rate}</th><th>{L.campCols.asOf}</th></tr></thead>
          <tbody>{shownCreators.flatMap(c => current.filter(s => s.om_account_id === c.om_account_id).map(s => <tr key={s.campaign_id}>
            <td><strong>{creatorLabel(c)}</strong></td>
            <td><span className={`pill ${s.status === 'active' ? 'replied' : ''}`}>{s.status ?? '—'}</span></td>
            <td><LocalTime lang={t.lang} iso={s.campaign_created_at} withDate /></td>
            <td className="num">{num(s.targeted)}</td><td className="num">{num(s.sent)}</td><td className="num">{num(s.replied)}</td>
            <td className="num">{s.sent ? pct(s.replied ?? 0, s.sent) : '—'}</td>
            <td className="muted small"><LocalTime lang={t.lang} iso={s.taken_at} withDate /></td>
          </tr>))}</tbody>
        </table></div>}
      <p className="muted small">{L.campaignNote} <Link className="link" href={hrefWith('/subs', baseParams, {})}>{L.fansLink}</Link></p>
    </details>
  </>;
}
