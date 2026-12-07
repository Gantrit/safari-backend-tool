import { requirePage } from '@/components/app-shell';
import { FilterLinks } from '@/components/filters';
import { hrefWith } from '@/lib/url';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { FanNotes } from '@/components/fan-notes';
import { Ago, LocalTime } from '@/components/local-time';
import { LineChart } from '@/components/charts';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, creatorLabel, dayKey, loadCreators, pct, requestTime, selectAll, timeAxis } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { fmtNum, type Dict, type Lang } from '@/lib/i18n';
import { REPLY_STATUSES, SUB_GROUPS, SUB_KINDS, SUB_KIND_LABEL, breakdown, classifySub, isReturning, type GroupCounts, type ReplyStatus, type SubGroup, type SubKind } from '@/lib/subs';
import { chatUrl, omChatUrl, type WelcomeStatus } from '@/lib/welcome';
import { ChatActions } from '@/components/chat-actions';
import { Fragment } from 'react';

export const dynamic = 'force-dynamic';

type Sub = { om_account_id: number; fan_id: string; subscribed_at: string; price_gross: number | null; type: string | null; action: string | null };
type Welcome = { om_account_id: number; fan_id: string; subscribed_at: string; status: WelcomeStatus; first_fan_reply_at: string | null; last_chatter_id: number | null; checked_at: string };
type Fan = { om_account_id: number; fan_id: string; username: string | null; custom_name: string | null };
type Status = ReplyStatus;

const FILTERS = ['open', 'unseen', 'seen', 'replied', 'all'] as const;
const GROUP_FILTERS = ['all', 'first', 'returning'] as const;
const STATUS_COLOR: Record<Status, string> = { replied: 'var(--green)', seen: 'var(--amber)', unseen: 'var(--red)', no_message: 'var(--blue)', pending: 'var(--muted)' };
const ORDER: Record<Status, number> = { unseen: 0, seen: 1, no_message: 2, pending: 3, replied: 4 };
const KIND_COLOR: Record<SubKind, string> = { paid: 'var(--blue)', free: 'var(--teal)', trial: 'var(--pink)' };
const MAX_ROWS = 300;

export default async function NewSubs({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('subs'), getT(), searchParams]);
  const L = t.subs;
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ);
  const filter = (FILTERS as readonly string[]).includes(params.status ?? '') ? params.status! : 'open';
  const creatorFilter = params.creator ? Number(params.creator) : null;
  const groupFilter = (GROUP_FILTERS as readonly string[]).includes(params.group ?? '') ? params.group as (typeof GROUP_FILTERS)[number] : 'all';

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

  const groupOf = (s: Sub): SubGroup => isReturning(s) ? 'returning' : 'first';
  const enriched = subs.map(s => ({ s, ...statusOf(s), kind: classifySub(s), group: groupOf(s) }));
  const split = breakdown(enriched, e => e.group, e => e.status);
  const replied = enriched.filter(e => e.status === 'replied');

  const byKind = SUB_KINDS.map(k => {
    const c = breakdown(enriched.filter(e => e.kind === k), e => e.group, e => e.status).all;
    return { k, all: c.total, checked: c.checked, replied: c.replied };
  });

  const { labels, series } = timeAxis(range, t);
  const perCreator = creators.filter(c => creatorFilter === null || c.om_account_id === creatorFilter).map(c => {
    const e = enriched.filter(x => x.s.om_account_id === c.om_account_id);
    return {
      c, subs: e.length, ...breakdown(e, x => x.group, x => x.status),
      kinds: Object.fromEntries(SUB_KINDS.map(k => [k, e.filter(x => x.kind === k).length])) as Record<SubKind, number>,
    };
  }).sort((a, b) => b.subs - a.subs);

  // Fan-Liste: jedes neue Abo im Zeitraum (Erst-Abos und Rückkehrer); Zähler passen zu den Kennzahlen oben.
  // Reihenfolge der Filter: 1. Creator (eigener Parameter fc, die obere Leiste bleibt unberührt), 2. Neu/Rückkehrer, 3. Status.
  const listCreator = creatorFilter ?? (params.fc && Number.isFinite(Number(params.fc)) ? Number(params.fc) : null);
  const isOpen = (e: { status: Status }) => e.status !== 'replied';
  const creatorCounts = new Map<number, { total: number; open: number }>();
  for (const e of enriched) {
    const c = creatorCounts.get(e.s.om_account_id) ?? { total: 0, open: 0 };
    c.total++; if (isOpen(e)) c.open++;
    creatorCounts.set(e.s.om_account_id, c);
  }
  const creatorRank = new Map([...creatorCounts.entries()].sort((a, b) => b[1].total - a[1].total).map(([id], i) => [id, i]));
  const inCreator = enriched.filter(e => listCreator === null || e.s.om_account_id === listCreator);
  const inGroup = inCreator.filter(e => groupFilter === 'all' || e.group === groupFilter);
  const groupCounts = {
    all: inCreator.length,
    first: inCreator.filter(e => e.group === 'first').length,
    returning: inCreator.filter(e => e.group === 'returning').length,
  };
  const counts = inGroup.reduce<Record<string, number>>((acc, e) => {
    acc[e.status] = (acc[e.status] ?? 0) + 1; acc.all = (acc.all ?? 0) + 1; if (isOpen(e)) acc.open = (acc.open ?? 0) + 1; return acc;
  }, {});
  const listRows = inGroup
    .filter(e => filter === 'all' || (filter === 'open' && e.status !== 'replied') || e.status === filter)
    .sort((a, b) => (listCreator === null ? (creatorRank.get(a.s.om_account_id) ?? 99) - (creatorRank.get(b.s.om_account_id) ?? 99) : 0)
      || ORDER[a.status] - ORDER[b.status] || Date.parse(b.s.subscribed_at) - Date.parse(a.s.subscribed_at));
  const rowsPerCreator = listRows.reduce((m, e) => m.set(e.s.om_account_id, (m.get(e.s.om_account_id) ?? 0) + 1), new Map<number, number>());
  const shown = listRows.slice(0, MAX_ROWS);
  const fanIds = [...new Set(shown.map(e => e.s.fan_id))];
  const fans = fanIds.length
    ? await selectAll<Fan>((a, b) => db.from('bt_fans').select('om_account_id, fan_id, username, custom_name').in('fan_id', fanIds).range(a, b))
    : [];
  const fanByKey = new Map(fans.map(f => [`${f.om_account_id}:${f.fan_id}`, f]));
  const creatorById = new Map(creators.map(c => [c.om_account_id, c]));
  const memberName = new Map((members.data ?? []).map(m => [Number(m.id), m.custom_name || m.name]));

  const baseParams = { ...rangeQuery(range), creator: params.creator, status: params.status, group: params.group, fc: params.fc };
  const omTemplate = process.env.OM_CHAT_URL_TEMPLATE;
  const listOpen = !!(params.status || params.fc || params.group);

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
        <div className="chart-head">
          <h2>{L.breakdownTitle}</h2>
          <span className="breakdown-total"><strong>{fmtNum(t.lang, split.all.total)}</strong> {L.stepNew}</span>
        </div>
        <div className="breakdown">
          {SUB_GROUPS.map(g => <GroupBox key={g} title={L.groups[g]} hint={L.groupHints[g]} c={split[g]} total={split.all.total} L={L} lang={t.lang} />)}
        </div>
        <p className="muted small">{L.breakdownHint}</p>
      </div>
      <div className="card">
        <h2>{L.byType}</h2>
        <div className="type-grid">{byKind.map(x => <div key={x.k} className="type-card" style={{ borderColor: KIND_COLOR[x.k] }}>
          <span className="muted small"><strong>{SUB_KIND_LABEL[x.k]}</strong></span>
          <span className="big">{fmtNum(t.lang, x.all)}</span>
          <span className="small">{x.replied} {L.replied} · <strong>{pct(x.replied, x.checked)}</strong> <span className="muted">{L.ofChecked}</span></span>
          <div className="meter"><i style={{ width: x.checked ? `${(x.replied / x.checked) * 100}%` : 0, background: KIND_COLOR[x.k] }} /></div>
          {x.checked === 0 && x.all > 0 && <span className="muted small">{L.notChecked}</span>}
          {x.checked > 0 && x.checked < x.all && <span className="muted small">{x.all - x.checked} {L.notChecked}</span>}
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
        <thead>
          <tr className="col-groups"><th></th><th></th><th colSpan={3} className="num">{L.colGroups.type}</th><th colSpan={2} className="num">{L.colGroups.replied}</th></tr>
          <tr><th>{L.cols.creator}</th><th className="num">{L.cols.subs}</th><th className="num">{L.cols.paid}</th><th className="num">{L.cols.free}</th>
          <th className="num">{L.cols.trial}</th><th className="num">{L.cols.firstReplied}</th><th className="num">{L.cols.returningReplied}</th></tr>
        </thead>
        <tbody>{perCreator.map(r => <tr key={r.c.om_account_id}>
          <td><strong>{creatorLabel(r.c)}</strong></td>
          <td className="num"><strong>{r.subs}</strong></td>
          <td className="num">{r.kinds.paid}</td><td className="num">{r.kinds.free}</td><td className="num">{r.kinds.trial}</td>
          {SUB_GROUPS.map(g => <RepliedCell key={g} c={r[g]} L={L} lang={t.lang} />)}
        </tr>)}</tbody>
      </table></div>
    </section>

    <details className="card" id="fans" open={listOpen}>
      <summary><h2>{L.fanList} <span className="muted small">· {split.all.total} · {L.filters.open} {split.all.total - split.all.replied}</span></h2></summary>
      <div className="fan-steps">
        {creatorFilter === null && <div className="fan-step">
          <span className="step-label">{L.fanListSteps.creator}</span>
          <FilterLinks base="/subs" param="fc" current={params.fc ?? ''} params={{ ...baseParams, status: filter }}
            options={[
              { value: '', label: `${t.common.allCreators} ${enriched.length}`, badge: L.openCount(enriched.filter(isOpen).length) },
              ...creators.filter(c => creatorCounts.has(c.om_account_id) || String(c.om_account_id) === params.fc)
                .sort((x, y) => (creatorRank.get(x.om_account_id) ?? 99) - (creatorRank.get(y.om_account_id) ?? 99))
                .map(c => { const n = creatorCounts.get(c.om_account_id); return { value: String(c.om_account_id), label: `${creatorLabel(c)} ${n?.total ?? 0}`, badge: n?.open ? L.openCount(n.open) : undefined }; }),
            ]} />
        </div>}
        <div className="fan-step">
          <span className="step-label">{L.fanListSteps.group}</span>
          <FilterLinks base="/subs" param="group" current={groupFilter === 'all' ? '' : groupFilter} params={{ ...baseParams, status: filter }}
            options={GROUP_FILTERS.map(g => ({ value: g === 'all' ? '' : g, label: `${L.groupFilters[g]} ${groupCounts[g]}` }))} />
        </div>
        <div className="fan-step">
          <span className="step-label">{L.fanListSteps.status}</span>
          <FilterLinks base="/subs" param="status" current={filter} params={baseParams}
            options={FILTERS.map(f => ({ value: f, label: `${L.filters[f]} ${counts[f] ?? 0}` }))} />
          <span className="muted small">{L.fanListHint}</span>
        </div>
      </div>
      {shown.length === 0
        ? <p className="muted">{L.noRows}</p>
        : <div className="table-wrap"><table className="fan-table">
          <thead><tr><th>{L.fanCols.fan}</th><th>{L.fanCols.subscribed}</th><th>{L.fanCols.group}</th><th>{L.fanCols.sub}</th><th>{L.fanCols.welcome}</th><th>{L.fanCols.lastChatter}</th><th></th></tr></thead>
          <tbody>{shown.map(({ s, status, w, group }, i) => {
            const creator = creatorById.get(s.om_account_id);
            const link = creator ? chatUrl(creator.platform, s.fan_id) : null;
            const fan = fanByKey.get(`${s.om_account_id}:${s.fan_id}`);
            const fanName = fan?.custom_name || fan?.username || L.fanFallback(s.fan_id);
            const newCreator = i === 0 || shown[i - 1].s.om_account_id !== s.om_account_id;
            const cc = creatorCounts.get(s.om_account_id);
            const omLink = creator && link ? omChatUrl(omTemplate, { fanId: s.fan_id, omAccountId: s.om_account_id, platformAccountId: creator.platform_account_id, username: fan?.username ?? null }) : null;
            return <Fragment key={`${s.om_account_id}:${s.fan_id}:${s.subscribed_at}`}>
              {newCreator && <tr className="creator-row" data-creator={s.om_account_id}><th colSpan={7}>
                {creatorLabel(creator)}<span className="muted small">{rowsPerCreator.get(s.om_account_id) ?? 0} {L.fanListShown} · {L.creatorHead(cc?.total ?? 0, cc?.open ?? 0)}</span>
              </th></tr>}
              <tr className="fan-row">
                <td><strong>{fanName}</strong>{fan?.username && fan.username !== fanName && <div className="muted small">@{fan.username}</div>}<FanNotes account={s.om_account_id} fan={s.fan_id} lang={t.lang} ai={!!process.env.ANTHROPIC_API_KEY} /></td>
                <td><Ago iso={s.subscribed_at} now={now} lang={t.lang} /><div className="muted small"><LocalTime lang={t.lang} iso={s.subscribed_at} withDate /></div></td>
                <td><span className={`pill group-${group}`}>{L.groupShort[group]}</span></td>
                <td>{s.price_gross === 0 ? L.free : s.price_gross != null ? `$${s.price_gross}` : '—'}{s.type && <div className="muted small">{s.type}</div>}</td>
                <td>
                  <span className={`pill ${status}`}>{status === 'pending' ? L.pending : t.status[status]}</span>
                  {w?.first_fan_reply_at && <div className="muted small">{L.replyAt} <LocalTime lang={t.lang} iso={w.first_fan_reply_at} withDate /></div>}
                  {w && status !== 'replied' && <div className="muted small">{L.checked} <Ago iso={w.checked_at} now={now} lang={t.lang} /></div>}
                </td>
                <td>{w?.last_chatter_id ? memberName.get(w.last_chatter_id) ?? `#${w.last_chatter_id}` : <span className="muted">—</span>}</td>
                <td>{link
                  ? <ChatActions link={link} omLink={omLink} username={fan?.username ?? null} lang={t.lang} />
                  : <span className="muted small">{L.noLink}</span>}</td>
              </tr>
            </Fragment>;
          })}</tbody>
        </table></div>}
      {listRows.length > MAX_ROWS && <p className="muted small">{shown.length} / {listRows.length} · <a className="link" href={hrefWith('/subs', baseParams, { range: 'today', from: undefined, to: undefined })}>{t.range.labels.today}</a></p>}
      <p className="muted small">{L.footnote}</p>
    </details>
  </>;
}

type SubsDict = Awaited<ReturnType<typeof getT>>['subs'];

// Eine Gruppe (Erst-Abos oder Rückkehrer): Anteil, Balken nach Status und Zahlen beantwortet / nicht beantwortet.
function GroupBox({ title, hint, c, total, L, lang }: { title: string; hint: string; c: GroupCounts; total: number; L: SubsDict; lang: 'en' | 'de' }) {
  const line = (label: string, value: number, cls = '', of = c.checked) => <li className={cls}>
    <span>{label}</span><strong>{fmtNum(lang, value)}</strong><span className="muted small">{pct(value, of)}</span>
  </li>;
  return <div className="group-box">
    <div className="group-head">
      <span className="muted small"><strong>{title}</strong> · {hint}</span>
      <span><span className="big">{fmtNum(lang, c.total)}</span> <span className="muted small">{pct(c.total, total)} {L.ofNew}</span></span>
    </div>
    <div className="status-bar" aria-hidden>{REPLY_STATUSES.filter(st => c[st] > 0).map(st =>
      <i key={st} style={{ flexGrow: c[st], background: STATUS_COLOR[st] }} title={`${L.statusLabels[st]}: ${c[st]}`} />)}</div>
    <ul className="group-lines">
      {line(L.statusLabels.replied, c.replied, 'replied')}
      {line(L.notRepliedLabel, c.notReplied, 'not-replied')}
      {line(L.statusLabels.seen, c.seen, 'sub')}
      {line(L.statusLabels.unseen, c.unseen, 'sub')}
      {line(L.statusLabels.no_message, c.no_message, 'sub')}
      {c.pending > 0 && line(L.statusLabels.pending, c.pending, 'pending', c.total)}
    </ul>
  </div>;
}

// „2 of 4“: beantwortet von allen neuen Subs der Gruppe; Prozent vom selben Nenner, damit die Zahlen zusammenpassen.
function RepliedCell({ c, L, lang }: { c: GroupCounts; L: Dict['subs']; lang: Lang }) {
  if (!c.total) return <td className="num muted">—</td>;
  return <td className="num" data-replied={`${c.replied}/${c.total}`}>
    {L.xOfY(fmtNum(lang, c.replied), fmtNum(lang, c.total))} · <strong>{pct(c.replied, c.total)}</strong>
    {c.checked < c.total && <div className="muted small">{c.total - c.checked} {L.notChecked}</div>}
  </td>;
}
