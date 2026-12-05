import Link from 'next/link';
import { requirePage } from '@/components/app-shell';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { FilterLinks } from '@/components/filters';
import { FanCell } from '@/components/fan-cell';
import { Ago, LocalTime } from '@/components/local-time';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, creatorLabel, dayKey, loadCreators, requestTime, selectAll } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { insightsDict } from '@/lib/i18n-insights';
import { fmtMoney } from '@/lib/i18n';
import { fanAlerts, welcomeAlerts, type Alert, type ChatStateRow, type WelcomeRow } from '@/lib/insights';
import { loadFanNames, loadNotesFields, loadTargets } from '@/lib/settings-data';

export const dynamic = 'force-dynamic';

type Sub = { om_account_id: number; fan_id: string; subscribed_at: string; action: string | null };
type FanSum = { om_account_id: number; fan_id: string; total: number; sales: number; tips: number; last_sale_at: string | null; expires_at: string | null };
const key = (x: { om_account_id: number; fan_id: string }) => `${x.om_account_id}:${x.fan_id}`;

export default async function Alerts({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('alerts'), getT(), searchParams]);
  const A = insightsDict(t.lang).alerts;
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, 'today');
  const creatorFilter = params.creator ? Number(params.creator) : null;
  const db = await createClient();
  const byCreator = <Q,>(q: Q): Q => creatorFilter === null ? q : (q as unknown as { eq: (c: string, v: number) => Q }).eq('om_account_id', creatorFilter);
  const [targets, fields] = await Promise.all([loadTargets(db), loadNotesFields(db)]);
  const since24h = new Date(now - 24 * 3600_000).toISOString();
  const notesSince = new Date(Math.min(Date.parse(range.fromIso), now - 7 * 86400_000)).toISOString();

  const [creators, chats, welcome, subs, notes, whales, members, webhookSeen] = await Promise.all([
    loadCreators(db),
    selectAll<ChatStateRow>((a, b) => byCreator(db.from('bt_chat_state').select('om_account_id, fan_id, last_fan_msg_at, last_our_msg_at, last_ppv_sent_at, last_ppv_price')
      .gte('last_fan_msg_at', since24h)).range(a, b)),
    selectAll<WelcomeRow>((a, b) => byCreator(db.from('bt_welcome_status').select('om_account_id, fan_id, subscribed_at, status, welcome_sent_at, last_outgoing_at, followups, first_fan_reply_at, last_chatter_id')
      .gte('subscribed_at', notesSince)).range(a, b)),
    selectAll<Sub>((a, b) => byCreator(db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at, action')
      .gte('subscribed_at', notesSince).in('action', ['subscribe', 'return', 'webhook'])).range(a, b)),
    selectAll<{ om_account_id: number; fan_id: string; filled: string[]; missing: string[]; note_count: number; checked_at: string }>((a, b) => byCreator(db.from('bt_fan_notes_check')
      .select('om_account_id, fan_id, filled, missing, note_count, checked_at')).range(a, b)),
    selectAll<FanSum>((a, b) => byCreator(db.from('bt_fan_summary').select('om_account_id, fan_id, total, sales, tips, last_sale_at, expires_at')
      .gte('total', targets.big_spender_min).order('total', { ascending: false })).range(a, b)),
    db.from('bt_om_members').select('id, name, custom_name'),
    db.from('bt_sync_state').select('value').eq('key', 'webhook:last').maybeSingle(),
  ]);

  const creatorOf = new Map(creators.map(c => [c.om_account_id, c]));
  const memberName = new Map(((members.data ?? []) as { id: number; name: string | null; custom_name: string | null }[]).map(m => [Number(m.id), m.custom_name || m.name || `#${m.id}`]));

  // Erst-Abos: neue Fans (action subscribe), Rückkehrer bekommen meist keine Welcome-Message.
  const firstTime = new Set(subs.filter(s => s.action === 'subscribe' || s.action === 'webhook').map(key));
  const welcomeInRange = welcome.filter(w => w.subscribed_at >= range.fromIso && w.subscribed_at <= range.toIso);
  const waiting = fanAlerts(chats, targets, now);
  const wAlerts = welcomeAlerts(welcome.filter(w => now - Date.parse(w.subscribed_at) <= 48 * 3600_000 || (w.subscribed_at >= range.fromIso && w.subscribed_at <= range.toIso)), firstTime, targets, now);
  const missingWelcome = wAlerts.filter(a => a.kind === 'welcome_missing');
  const noFollowup = wAlerts.filter(a => a.kind === 'seen_no_followup');

  const whaleList = whales.filter(f => Number(f.sales) + Number(f.tips) >= targets.big_spender_min && (!f.expires_at || Date.parse(f.expires_at) > now)
    && (!f.last_sale_at || now - Date.parse(f.last_sale_at) > targets.whale_no_ppv_days * 86400_000)).slice(0, 50);

  const notesOf = new Map(notes.map(n => [key(n), n]));
  const repliedRecent = welcome.filter(w => w.status === 'replied' && now - Date.parse(w.subscribed_at) <= 7 * 86400_000);
  const notesOpen = repliedRecent.filter(w => { const n = notesOf.get(key(w)); return !n || n.missing.length > 0; })
    .sort((a, b) => Date.parse(b.subscribed_at) - Date.parse(a.subscribed_at));

  // Erinnerung fürs Team: neue Subs im Zeitraum, wie viele antworteten, wie viele mit (vollständigen) Notizen.
  const firstInRange = welcomeInRange.filter(w => firstTime.has(key(w)));
  const replied = firstInRange.filter(w => w.status === 'replied');
  const withNotes = replied.filter(w => (notesOf.get(key(w))?.note_count ?? 0) > 0);
  const complete = replied.filter(w => { const n = notesOf.get(key(w)); return n && n.missing.length === 0; });
  const subsInRange = subs.filter(s => s.subscribed_at >= range.fromIso && s.subscribed_at <= range.toIso && (s.action === 'subscribe' || s.action === 'webhook')).length;

  const allKeys = [...waiting, ...missingWelcome, ...noFollowup, ...whaleList, ...notesOpen.slice(0, 100)].map(x => ({ om_account_id: x.om_account_id, fan_id: x.fan_id }));
  const names = await loadFanNames(db, allKeys);
  const spendKeys = [...waiting].map(k => ({ om_account_id: k.om_account_id, fan_id: k.fan_id }));
  const spend = new Map<string, number>();
  if (spendKeys.length) {
    for (const acc of new Set(spendKeys.map(k => k.om_account_id))) {
      const ids = spendKeys.filter(k => k.om_account_id === acc).map(k => k.fan_id);
      const { data } = await db.from('bt_fan_summary').select('om_account_id, fan_id, sales, tips').eq('om_account_id', acc).in('fan_id', ids.slice(0, 300));
      for (const f of (data ?? []) as FanSum[]) spend.set(key(f), Number(f.sales) + Number(f.tips));
    }
  }
  // Wartende Fans: wer am meisten ausgegeben hat zuerst, bei Gleichstand wer länger wartet.
  waiting.sort((a, b) => (spend.get(key(b)) ?? 0) - (spend.get(key(a)) ?? 0) || b.minutes - a.minutes);
  const welcomeBy = new Map(welcome.map(w => [key(w), w]));
  const money = (v: number) => fmtMoney(t.lang, v);
  const baseParams = { ...rangeQuery(range), creator: params.creator };

  const fanTd = (x: { om_account_id: number; fan_id: string }) => <td><FanCell fanId={x.fan_id} fan={names.get(key(x))} creator={creatorOf.get(x.om_account_id)} lang={t.lang} /></td>;
  const creatorTd = (x: { om_account_id: number }) => <td>{creatorLabel(creatorOf.get(x.om_account_id))}</td>;
  const alertTable = (list: Alert[], extra?: 'spend' | 'chatter') => list.length === 0 ? <p className="muted">{A.none}</p> : <div className="table-wrap"><table>
    <thead><tr><th>{A.cols.fan}</th><th>{A.cols.creator}</th><th>{A.cols.what}</th><th className="num">{A.cols.waiting}</th><th>{A.cols.since}</th>
      {extra === 'spend' && <th className="num">{A.cols.spent}</th>}{extra === 'chatter' && <th>{A.cols.lastChatter}</th>}</tr></thead>
    <tbody>{list.map(a => <tr key={`${a.kind}-${key(a)}`} data-alert={a.kind}>
      {fanTd(a)}{creatorTd(a)}
      <td><span className={`pill level-${a.level}`}>{A.kinds[a.kind]}</span>{a.extra?.price ? <div className="muted small">{A.ppvPrice(money(Number(a.extra.price)))}</div> : null}</td>
      <td className="num"><strong className={a.level === 'bad' ? 'danger-text' : undefined}>{A.min(a.minutes)}</strong></td>
      <td><LocalTime lang={t.lang} iso={a.since} withDate /></td>
      {extra === 'spend' && <td className="num">{spend.has(key(a)) ? money(spend.get(key(a))!) : '—'}</td>}
      {extra === 'chatter' && <td>{(() => { const id = welcomeBy.get(key(a))?.last_chatter_id; return id ? memberName.get(Number(id)) ?? `#${id}` : '—'; })()}</td>}
    </tr>)}</tbody>
  </table></div>;

  return <>
    <div className="page-head">
      <div>
        <h1>{A.title}</h1>
        <p className="muted small">{A.intro}</p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/alerts" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={dayKey(now)} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/alerts" param="creator" current={params.creator ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
    </div>

    <section className="card notice" id="summary">
      <p className="muted small" style={{ margin: 0 }}>{A.summary} · {t.range.labels[range.key]}</p>
      <p className="summary-line" style={{ margin: '4px 0 0' }}>{A.summaryLine(subsInRange, replied.length, withNotes.length, complete.length)}</p>
    </section>

    <section className="kpis">
      <a className="kpi" href="#waiting"><span>{A.sections.waiting}</span><strong className={waiting.length ? 'danger-text' : 'ok-text'}>{waiting.length}</strong><small>&gt; {targets.fan_wait_alert_min} min</small></a>
      <a className="kpi" href="#welcome"><span>{A.sections.welcome}</span><strong className={missingWelcome.length ? 'danger-text' : 'ok-text'}>{missingWelcome.length}</strong><small>&gt; {targets.welcome_alert_after_min} min</small></a>
      <a className="kpi" href="#followup"><span>{A.sections.followup}</span><strong>{noFollowup.length}</strong><small>&gt; {targets.followup_after_seen_min} min</small></a>
      <a className="kpi" href="#whales"><span>{A.sections.whales}</span><strong>{whaleList.length}</strong><small>{targets.whale_no_ppv_days}+ d</small></a>
      <a className="kpi" href="#notes"><span>{A.sections.notes}</span><strong>{notesOpen.length}</strong><small>{repliedRecent.length - notesOpen.length} {A.complete}</small></a>
    </section>

    <section className="card" id="waiting">
      <h2>{A.sections.waiting}</h2>
      <p className="muted small">{A.hints.waiting(targets.fan_wait_alert_min, targets.ppv_followup_min)}</p>
      {!(webhookSeen.data && now - Date.parse((webhookSeen.data.value as { at?: string }).at ?? '') < 3 * 86400_000) && <p className="notice small">{A.webhookOff}</p>}
      {alertTable(waiting, 'spend')}
    </section>

    <section className="card" id="welcome">
      <h2>{A.sections.welcome}</h2>
      <p className="muted small">{A.hints.welcome(targets.welcome_alert_after_min)}</p>
      {alertTable(missingWelcome)}
    </section>

    <section className="card" id="followup">
      <h2>{A.sections.followup}</h2>
      <p className="muted small">{A.hints.followup(targets.followup_after_seen_min)}</p>
      {alertTable(noFollowup, 'chatter')}
    </section>

    <section className="card" id="whales">
      <h2>{A.sections.whales}</h2>
      <p className="muted small">{A.hints.whales(targets.whale_no_ppv_days)} <Link className="link" href="/fans?seg=nosale">→</Link></p>
      {whaleList.length === 0 ? <p className="muted">{A.none}</p> : <div className="table-wrap"><table>
        <thead><tr><th>{A.cols.fan}</th><th>{A.cols.creator}</th><th className="num">{A.cols.spent}</th><th>{A.cols.lastPpv}</th></tr></thead>
        <tbody>{whaleList.map(f => <tr key={key(f)}>{fanTd(f)}{creatorTd(f)}<td className="num"><strong>{money(Number(f.sales) + Number(f.tips))}</strong></td>
          <td>{f.last_sale_at ? <Ago iso={f.last_sale_at} now={now} lang={t.lang} /> : <span className="muted">{A.never}</span>}</td></tr>)}</tbody>
      </table></div>}
    </section>

    <section className="card" id="notes">
      <h2>{A.sections.notes}</h2>
      <p className="muted small">{A.hints.notes} {A.notesTemplate}: {fields.map(f => f.name).join(', ')}.</p>
      {notesOpen.length === 0 ? <p className="muted">{A.none}</p> : <div className="table-wrap"><table>
        <thead><tr><th>{A.cols.fan}</th><th>{A.cols.creator}</th><th>{A.cols.since}</th><th>{A.cols.missing}</th><th>{A.cols.lastChatter}</th></tr></thead>
        <tbody>{notesOpen.slice(0, 100).map(w => { const n = notesOf.get(key(w)); return <tr key={key(w)}>{fanTd(w)}{creatorTd(w)}
          <td><Ago iso={w.subscribed_at} now={now} lang={t.lang} /></td>
          <td><div className="missing-list">{(n ? n.missing : fields.map(f => f.name)).map(m => <span key={m} className="pill small level-warn">{m}</span>)}{!n && <span className="muted small">…</span>}</div></td>
          <td>{w.last_chatter_id ? memberName.get(Number(w.last_chatter_id)) ?? `#${w.last_chatter_id}` : '—'}</td></tr>; })}</tbody>
      </table></div>}
    </section>
  </>;
}
