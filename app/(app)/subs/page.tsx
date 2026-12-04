import { requireMemberOrRedirect } from '@/components/app-shell';
import { FilterLinks } from '@/components/filters';
import { hrefWith } from '@/lib/url';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { FanNotes } from '@/components/fan-notes';
import { Ago, LocalTime } from '@/components/local-time';
import { Funnel, LineChart } from '@/components/charts';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, creatorLabel, dayKey, loadCreators, pct, requestTime, selectAll, timeAxis } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { fmtNum } from '@/lib/i18n';
import { SUB_KINDS, SUB_KIND_LABEL, classifySub, isReturning, type SubKind } from '@/lib/subs';
import { chatUrl, type WelcomeStatus } from '@/lib/welcome';

export const dynamic = 'force-dynamic';

type Sub = { om_account_id: number; fan_id: string; subscribed_at: string; price_gross: number | null; type: string | null; action: string | null };
type Welcome = { om_account_id: number; fan_id: string; subscribed_at: string; status: WelcomeStatus; first_fan_reply_at: string | null; last_chatter_id: number | null; checked_at: string };
type Fan = { om_account_id: number; fan_id: string; username: string | null; custom_name: string | null };
type Status = WelcomeStatus | 'pending';

const FILTERS = ['open', 'unseen', 'seen', 'replied', 'all'] as const;
const ORDER: Record<Status, number> = { unseen: 0, seen: 1, no_message: 2, pending: 3, replied: 4 };
const KIND_COLOR: Record<SubKind, string> = { paid: 'var(--blue)', free: 'var(--teal)', trial: 'var(--pink)' };
const MAX_ROWS = 300;

export default async function NewSubs({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requireMemberOrRedirect(), getT(), searchParams]);
  const L = t.subs;
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ);
  const filter = (FILTERS as readonly string[]).includes(params.status ?? '') ? params.status! : 'open';
  const creatorFilter = params.creator ? Number(params.creator) : null;

  const db = await createClient();
  const byCreator = <Q,>(q: Q): Q => creatorFilter === null ? q : (q as unknown as { eq: (c: string, v: number) => Q }).eq('om_account_id', creatorFilter);
  const [creators, subsRaw, welcome, members] = await Promise.all([
    loadCreators(db),
    selectAll<Sub>((a, b) => byCreator(db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at, price_gross, type, action')
      .gte('subscribed_at', range.fromIso).lte('subscribed_at', range.toIso).neq('action', 'prolong')).order('subscribed_at', { ascending: false }).range(a, b)),
    selectAll<Welcome>((a, b) => byCreator(db.from('bt_welcome_status').select('om_account_id, fan_id, subscribed_at, status, first_fan_reply_at, last_chatter_id, checked_at')
      .gte('subscribed_at', new Date(Date.parse(range.fromIso) - 3600_000).toISOString()).lte('subscribed_at', range.toIso)).range(a, b)),
    db.from('bt_om_members').select('id, name, custom_name'),
  ]);

  // Webhook-Platzhalter nur zeigen, solange der Sync das echte Abo noch nicht geholt hat.
  const real = new Set(subsRaw.filter(s => s.action !== 'webhook').map(s => `${s.om_account_id}:${s.fan_id}`));
  const subs = subsRaw.filter(s => s.action !== 'webhook' || !real.has(`${s.om_account_id}:${s.fan_id}`));
  const welcomeByKey = new Map(welcome.map(w => [`${w.om_account_id}:${w.fan_id}`, w]));
  // Status gehört zum Abo, wenn der geprüfte Abo-Zeitpunkt passt (Toleranz 1 h für Webhook-Platzhalter).
  const statusOf = (s: Sub): { status: Status; w?: Welcome } => {
    const w = welcomeByKey.get(`${s.om_account_id}:${s.fan_id}`);
    if (!w || Math.abs(Date.parse(w.subscribed_at) - Date.parse(s.subscribed_at)) > 3600_000) return { status: 'pending' };
    return { status: w.status, w };
  };

  const firstTime = subs.filter(s => !isReturning(s));
  const enriched = firstTime.map(s => ({ s, ...statusOf(s), kind: classifySub(s) }));
  const checked = enriched.filter(e => e.status !== 'pending');
  const replied = checked.filter(e => e.status === 'replied');

  const byKind = SUB_KINDS.map(k => {
    const all = subs.filter(s => classifySub(s) === k);
    const ft = enriched.filter(e => e.kind === k);
    const ch = ft.filter(e => e.status !== 'pending');
    return { k, all: all.length, checked: ch.length, replied: ch.filter(e => e.status === 'replied').length };
  });

  const { labels, series } = timeAxis(range, t);
  const perCreator = creators.filter(c => creatorFilter === null || c.om_account_id === creatorFilter).map(c => {
    const list = subs.filter(s => s.om_account_id === c.om_account_id);
    const e = enriched.filter(x => x.s.om_account_id === c.om_account_id);
    const ch = e.filter(x => x.status !== 'pending');
    return {
      c, subs: list.length, returning: list.filter(isReturning).length,
      kinds: Object.fromEntries(SUB_KINDS.map(k => [k, list.filter(s => classifySub(s) === k).length])) as Record<SubKind, number>,
      checked: ch.length, replied: ch.filter(x => x.status === 'replied').length,
    };
  }).sort((a, b) => b.subs - a.subs);

  // Fan-Liste: je Fan das jüngste Erst-Abo im Zeitraum
  const latest = new Map<string, (typeof enriched)[number]>();
  for (const e of enriched) if (!latest.has(`${e.s.om_account_id}:${e.s.fan_id}`)) latest.set(`${e.s.om_account_id}:${e.s.fan_id}`, e);
  const counts = [...latest.values()].reduce<Record<string, number>>((acc, e) => {
    acc[e.status] = (acc[e.status] ?? 0) + 1; acc.all = (acc.all ?? 0) + 1; if (e.status !== 'replied') acc.open = (acc.open ?? 0) + 1; return acc;
  }, {});
  const listRows = [...latest.values()]
    .filter(e => filter === 'all' || (filter === 'open' && e.status !== 'replied') || e.status === filter)
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || Date.parse(b.s.subscribed_at) - Date.parse(a.s.subscribed_at));
  const shown = listRows.slice(0, MAX_ROWS);
  const fanIds = [...new Set(shown.map(e => e.s.fan_id))];
  const fans = fanIds.length
    ? await selectAll<Fan>((a, b) => db.from('bt_fans').select('om_account_id, fan_id, username, custom_name').in('fan_id', fanIds).range(a, b))
    : [];
  const fanByKey = new Map(fans.map(f => [`${f.om_account_id}:${f.fan_id}`, f]));
  const creatorById = new Map(creators.map(c => [c.om_account_id, c]));
  const memberName = new Map((members.data ?? []).map(m => [Number(m.id), m.custom_name || m.name]));

  const baseParams = { ...rangeQuery(range), creator: params.creator, status: params.status };

  return <>
    <div className="page-head">
      <div>
        <h1>{L.title}</h1>
        <p className="muted small">{L.intro}</p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/subs" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={dayKey(now)} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/subs" param="creator" current={params.creator ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
    </div>

    <section className="two-col">
      <div className="card">
        <h2>{L.funnelTitle}</h2>
        <Funnel ofPrev={t.common.ofPrev} ofFirst={t.common.ofFirst} format={v => fmtNum(t.lang, v)} steps={[
          { label: L.stepNew, hint: L.stepNewHint, value: subs.length, color: 'var(--accent)' },
          { label: L.stepFirst, hint: L.stepFirstHint, value: firstTime.length, color: 'var(--blue)' },
          { label: L.stepChecked, hint: L.stepCheckedHint, value: checked.length, color: 'var(--violet)' },
          { label: L.stepReplied, hint: L.stepRepliedHint, value: replied.length, color: 'var(--green)' },
        ]} />
      </div>
      <div className="card">
        <h2>{L.byType}</h2>
        <div className="type-grid">{byKind.map(x => <div key={x.k} className="type-card" style={{ borderColor: KIND_COLOR[x.k] }}>
          <span className="muted small"><strong>{SUB_KIND_LABEL[x.k]}</strong></span>
          <span className="big">{fmtNum(t.lang, x.all)}</span>
          <span className="small">{x.replied} {L.replied} · <strong>{pct(x.replied, x.checked)}</strong> <span className="muted">{L.ofChecked}</span></span>
          <div className="meter"><i style={{ width: x.checked ? `${(x.replied / x.checked) * 100}%` : 0, background: KIND_COLOR[x.k] }} /></div>
          {x.checked === 0 && x.all > 0 && <span className="muted small">{L.notChecked}</span>}
        </div>)}</div>
        <p className="muted small" style={{ marginTop: 12 }}>{t.dash.paidHint}. Trial: {t.dash.trialHint}. Free: {t.dash.freeHint}.</p>
      </div>
    </section>

    <section className="card">
      <div className="chart-head">
        <h2>{L.chartTitle}</h2>
        <div className="legend">
          {SUB_KINDS.map(k => <span key={k}><i style={{ background: KIND_COLOR[k] }} />{SUB_KIND_LABEL[k]}</span>)}
          <span><i style={{ background: 'var(--green)' }} />{L.repliedLine}</span>
        </div>
      </div>
      <LineChart width={1200} height={260} labels={labels} series={[
        ...SUB_KINDS.map(k => ({ name: SUB_KIND_LABEL[k], color: KIND_COLOR[k], values: series(subs.filter(s => classifySub(s) === k), s => s.subscribed_at) })),
        { name: L.repliedLine, color: 'var(--green)', values: series(replied, e => e.s.subscribed_at) },
      ]} />
    </section>

    <section className="card">
      <h2>{L.perCreator}</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>{L.cols.creator}</th><th className="num">{L.cols.subs}</th><th className="num">{L.cols.paid}</th><th className="num">{L.cols.free}</th>
          <th className="num">{L.cols.trial}</th><th className="num">{L.cols.returning}</th><th className="num">{L.cols.replied}</th><th className="num">{L.cols.rate}</th></tr></thead>
        <tbody>{perCreator.map(r => <tr key={r.c.om_account_id}>
          <td><strong>{creatorLabel(r.c)}</strong></td>
          <td className="num"><strong>{r.subs}</strong></td>
          <td className="num">{r.kinds.paid}</td><td className="num">{r.kinds.free}</td><td className="num">{r.kinds.trial}</td>
          <td className="num">{r.returning}</td>
          <td className="num">{r.replied} <span className="muted small">/ {r.checked}</span></td>
          <td className="num"><strong>{pct(r.replied, r.checked)}</strong></td>
        </tr>)}</tbody>
      </table></div>
    </section>

    <details className="card" open={!!params.status}>
      <summary><h2>{L.fanList} <span className="muted small">· {counts.all ?? 0} · {L.filters.open} {counts.open ?? 0}</span></h2></summary>
      <div className="filters">
        <FilterLinks base="/subs" param="status" current={filter} params={baseParams}
          options={FILTERS.map(f => ({ value: f, label: `${L.filters[f]} ${counts[f] ?? 0}` }))} />
        <span className="muted small">{L.fanListHint}</span>
      </div>
      {shown.length === 0
        ? <p className="muted">{L.noRows}</p>
        : <div className="table-wrap"><table>
          <thead><tr><th>{L.fanCols.fan}</th><th>{L.fanCols.creator}</th><th>{L.fanCols.subscribed}</th><th>{L.fanCols.sub}</th><th>{L.fanCols.welcome}</th><th>{L.fanCols.lastChatter}</th><th></th></tr></thead>
          <tbody>{shown.map(({ s, status, w }) => {
            const creator = creatorById.get(s.om_account_id);
            const link = creator ? chatUrl(creator.platform, s.fan_id) : null;
            const fan = fanByKey.get(`${s.om_account_id}:${s.fan_id}`);
            const fanName = fan?.custom_name || fan?.username || L.fanFallback(s.fan_id);
            return <tr key={`${s.om_account_id}:${s.fan_id}`}>
              <td><strong>{fanName}</strong>{fan?.username && fan.username !== fanName && <div className="muted small">@{fan.username}</div>}<FanNotes account={s.om_account_id} fan={s.fan_id} lang={t.lang} /></td>
              <td>{creatorLabel(creator)}</td>
              <td><Ago iso={s.subscribed_at} now={now} lang={t.lang} /><div className="muted small"><LocalTime lang={t.lang} iso={s.subscribed_at} withDate /></div></td>
              <td>{s.price_gross === 0 ? L.free : s.price_gross != null ? `$${s.price_gross}` : '—'}{s.type && <div className="muted small">{s.type}</div>}</td>
              <td>
                <span className={`pill ${status}`}>{status === 'pending' ? L.pending : t.status[status]}</span>
                {w?.first_fan_reply_at && <div className="muted small">{L.replyAt} <LocalTime lang={t.lang} iso={w.first_fan_reply_at} withDate /></div>}
                {w && status !== 'replied' && <div className="muted small">{L.checked} <Ago iso={w.checked_at} now={now} lang={t.lang} /></div>}
              </td>
              <td>{w?.last_chatter_id ? memberName.get(w.last_chatter_id) ?? `#${w.last_chatter_id}` : <span className="muted">—</span>}</td>
              <td>{link
                ? <a className="btn primary small" href={link} target="_blank" rel="noopener noreferrer">{L.openChat}</a>
                : <span className="muted small">{L.noLink}</span>}</td>
            </tr>;
          })}</tbody>
        </table></div>}
      {listRows.length > MAX_ROWS && <p className="muted small">{shown.length} / {listRows.length} · <a className="link" href={hrefWith('/subs', baseParams, { range: 'today', from: undefined, to: undefined })}>{t.range.labels.today}</a></p>}
      <p className="muted small">{L.footnote}</p>
    </details>
  </>;
}
