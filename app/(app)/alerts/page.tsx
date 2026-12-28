import { requirePage } from '@/components/app-shell';
import { refreshShownNames } from '@/lib/fan-names';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { FilterLinks } from '@/components/filters';
import { FanCell } from '@/components/fan-cell';
import { Age } from '@/components/local-time';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, creatorLabel, dayKey, loadCreators, requestTime, selectAll } from '@/lib/data';
import { inRange, resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { insightsDict } from '@/lib/i18n-insights';
import { fmtMoney } from '@/lib/i18n';
import { compactAge } from '@/lib/time';
import { fanAlerts, sortTodos, TODO_TYPES, todoTypeOf, welcomeAlerts, type Alert, type ChatStateRow, type TodoType, type WelcomeRow } from '@/lib/insights';
import { loadFanNames, loadNotesFields, loadSpent, loadTargets } from '@/lib/settings-data';
import { handledFilter } from '@/lib/telegram-bot';
import { buildSpenderRows, needsNotes, spendByFan, type NotesCheck, type Tx } from '@/lib/spenders';
import { accountParam } from '@/lib/url';

// Zeit für das Nachladen der Fan-Namen im Hintergrund (nach der Antwort).
export const maxDuration = 90;

export const dynamic = 'force-dynamic';

type Sub = { om_account_id: number; fan_id: string; subscribed_at: string; action: string | null };
type FanSum = { om_account_id: number; fan_id: string; total: number; sales: number; tips: number; last_sale_at: string | null; expires_at: string | null };
const key = (x: { om_account_id: number; fan_id: string }) => `${x.om_account_id}:${x.fan_id}`;
// In „Alle“ nur die dringendsten zeigen, damit niemand scrollen muss; je Art bis zu 200.
const ALL_LIMIT = 25;
const TYPE_LIMIT = 200;

// Alerts = To-do-Liste (Tan 6.12.): eine Zeile pro Fan mit dem nächsten Schritt, dringendstes zuerst, ein Klick zum Chat.
// „Notes“ (Tan 16.12.): Käufer der letzten 7 Tage ab notes_min_spend mit leeren/unvollständigen OM-Notizen; Details unter Top Spenders.
export default async function Alerts({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('alerts'), getT(), searchParams]);
  const A = insightsDict(t.lang).alerts;
  const T = A.todo;
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, 'today');
  const creatorFilter = accountParam(params.creator);
  const type: TodoType | 'all' = (TODO_TYPES as string[]).includes(params.type ?? '') ? params.type as TodoType : 'all';
  const db = await createClient();
  const byCreator = <Q,>(q: Q): Q => creatorFilter === null ? q : (q as unknown as { eq: (c: string, v: number) => Q }).eq('om_account_id', creatorFilter);
  const since24h = new Date(now - 24 * 3600_000).toISOString();
  const welcomeSince = new Date(Math.min(Date.parse(range.fromIso), now - 48 * 3600_000)).toISOString();

  const targetsP = loadTargets(db);
  const [targets, creators, chats, welcome, subs, bigSpenders, members, webhookSeen, notesFields, recentTx, telegramDone] = await Promise.all([
    targetsP,
    loadCreators(db),
    selectAll<ChatStateRow>(() => byCreator(db.from('bt_chat_state').select('om_account_id, fan_id, last_fan_msg_at, last_our_msg_at, last_ppv_sent_at, last_ppv_price')
      .gte('last_fan_msg_at', since24h)), ['om_account_id', 'fan_id']),
    selectAll<WelcomeRow>(() => byCreator(db.from('bt_welcome_status').select('om_account_id, fan_id, subscribed_at, status, welcome_sent_at, last_outgoing_at, followups, first_fan_reply_at, last_chatter_id')
      .gte('subscribed_at', welcomeSince)), ['om_account_id', 'fan_id']),
    selectAll<Sub>(() => byCreator(db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at, action')
      .gte('subscribed_at', welcomeSince).in('action', ['subscribe', 'return', 'webhook'])), ['id']),
    // Big-Spender-Schwelle gilt für PPV + Trinkgeld (spent), wie in Fan Priority.
    targetsP.then(tg => selectAll<FanSum & { spent: number }>(() => byCreator(db.from('bt_fan_summary').select('om_account_id, fan_id, total, sales, tips, spent, last_sale_at, expires_at')
      .gte('spent', tg.big_spender_min)).order('spent', { ascending: false }), ['om_account_id', 'fan_id'])),
    db.from('bt_om_members').select('id, name, custom_name'),
    db.from('bt_sync_state').select('value').eq('key', 'webhook:last').maybeSingle(),
    loadNotesFields(db),
    selectAll<Tx>(() => byCreator(db.from('bt_transactions').select('om_account_id, fan_id, amount, type, occurred_at')
      .gte('occurred_at', new Date(now - 7 * 86400_000).toISOString()).not('fan_id', 'is', null)), ['id']),
    // In Telegram auf „Done“ getippt: diese Fan-Nachricht ist erledigt, bis der Fan wieder schreibt.
    db.from('bt_telegram_alerts').select('om_account_id, fan_id, since').eq('status', 'done').gte('since', since24h),
  ]);

  const creatorOf = new Map(creators.map(c => [c.om_account_id, c]));
  const memberName = new Map(((members.data ?? []) as { id: number; name: string | null; custom_name: string | null }[]).map(m => [Number(m.id), m.custom_name || m.name || `#${m.id}`]));
  // Ausgaben der übrigen Fans, die in der Liste stehen können (statt aller Käufer).
  const spend = await loadSpent(db, [...chats, ...welcome, ...recentTx.flatMap(x => (x.fan_id ? [{ om_account_id: x.om_account_id, fan_id: x.fan_id }] : []))]);
  for (const f of bigSpenders) spend.set(key(f), Number(f.spent) || 0);

  // Erst-Abos: neue Fans (action subscribe), Rückkehrer bekommen meist keine Welcome-Message.
  const firstTime = new Set(subs.filter(s => s.action === 'subscribe' || s.action === 'webhook').map(key));
  const handled = handledFilter(telegramDone.data ?? []);
  const waiting = fanAlerts(chats, targets, now).filter(a => !handled(a));
  const wAlerts = welcomeAlerts(welcome.filter(w => now - Date.parse(w.subscribed_at) <= 48 * 3600_000 || inRange(w.subscribed_at, range)), firstTime, targets, now);
  const whales: Alert[] = bigSpenders
    .filter(f => Number(f.spent) >= targets.big_spender_min && (!f.expires_at || Date.parse(f.expires_at) > now)
      && (!f.last_sale_at || now - Date.parse(f.last_sale_at) > targets.whale_no_ppv_days * 86400_000))
    .map(f => ({ kind: 'whale_no_ppv' as const, om_account_id: f.om_account_id, fan_id: f.fan_id, since: f.last_sale_at ?? '', level: 'warn' as const,
      minutes: f.last_sale_at ? Math.round((now - Date.parse(f.last_sale_at)) / 60_000) : Number.MAX_SAFE_INTEGER }));

  // Notizen: Käufer der letzten 7 Tage ab Mindestbetrag (Gesamtausgaben), deren OM-Notizen geprüft und unvollständig sind.
  const recent = spendByFan(recentTx).filter(r => (spend.get(r.key) ?? 0) >= targets.notes_min_spend && targets.notes_min_spend >= 0);
  const notesChecks = new Map<string, NotesCheck>();
  await Promise.all([...new Set(recent.map(r => r.om_account_id))].flatMap(acc => {
    const ids = recent.filter(r => r.om_account_id === acc).map(r => r.fan_id);
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150));
    return chunks.map(async chunk => {
      const { data, error } = await db.from('bt_fan_notes_check').select('om_account_id, fan_id, filled, missing, note_count, checked_at').eq('om_account_id', acc).in('fan_id', chunk);
      if (error) throw new Error(error.message);
      for (const c of (data ?? []) as NotesCheck[]) notesChecks.set(key(c), c);
    });
  }));
  const notesRows = buildSpenderRows(recent, spend, notesChecks, notesFields, targets).filter(needsNotes);
  const notesMissing = new Map(notesRows.map(r => [r.key, r.missing]));
  const notes: Alert[] = notesRows.map(r => ({ kind: 'notes_missing' as const, om_account_id: r.om_account_id, fan_id: r.fan_id, since: r.lastBuyAt,
    minutes: Math.round((now - Date.parse(r.lastBuyAt)) / 60_000), level: r.tier === 'big' ? 'bad' as const : 'warn' as const }));

  // Ein Fan nur einmal in der Liste: der dringendste Eintrag gewinnt.
  const sorted = sortTodos([...waiting, ...wAlerts, ...whales, ...notes], a => spend.get(key(a)) ?? 0);
  const seen = new Set<string>();
  const todos = sorted.filter(a => !seen.has(key(a)) && !!seen.add(key(a)));
  const counts = Object.fromEntries(TODO_TYPES.map(ty => [ty, todos.filter(a => todoTypeOf(a.kind) === ty).length])) as Record<TodoType, number>;
  const list = type === 'all' ? todos : todos.filter(a => todoTypeOf(a.kind) === type);
  const shown = list.slice(0, type === 'all' ? ALL_LIMIT : TYPE_LIMIT);

  // Kontext nur für die gezeigten Zeilen: Name, letzte Fan-Nachricht (Big Spender).
  const lastFanMsg = new Map<string, string>();
  const chatterOf = new Map<string, number>();
  const whaleShown = shown.filter(a => a.kind === 'whale_no_ppv');
  const notesShown = shown.filter(a => a.kind === 'notes_missing');
  const [names] = await Promise.all([
    loadFanNames(db, shown),
    ...[...new Set(whaleShown.map(a => a.om_account_id))].map(async acc => {
      const { data } = await db.from('bt_chat_state').select('om_account_id, fan_id, last_fan_msg_at').eq('om_account_id', acc)
        .in('fan_id', whaleShown.filter(a => a.om_account_id === acc).map(a => a.fan_id));
      for (const c of (data ?? []) as ChatStateRow[]) if (c.last_fan_msg_at) lastFanMsg.set(key(c), c.last_fan_msg_at);
    }),
    // Zuständig für Notizen: wer zuletzt als Chatter mit dem Fan schrieb.
    ...[...new Set(notesShown.map(a => a.om_account_id))].map(async acc => {
      const { data } = await db.from('bt_chat_state').select('om_account_id, fan_id, last_chatter_id').eq('om_account_id', acc)
        .in('fan_id', notesShown.filter(a => a.om_account_id === acc).map(a => a.fan_id)).not('last_chatter_id', 'is', null);
      for (const c of (data ?? []) as { om_account_id: number; fan_id: string; last_chatter_id: number }[]) chatterOf.set(key(c), Number(c.last_chatter_id));
    }),
  ]);
  refreshShownNames(shown, names);

  // Erinnerung fürs Team: neue Subs im Zeitraum und wie viele auf die Welcome-Message antworteten.
  const firstInRange = welcome.filter(w => inRange(w.subscribed_at, range) && firstTime.has(key(w)));
  const replied = firstInRange.filter(w => w.status === 'replied');
  const subsInRange = subs.filter(s => inRange(s.subscribed_at, range) && (s.action === 'subscribe' || s.action === 'webhook')).length;

  const welcomeBy = new Map(welcome.map(w => [key(w), w]));
  const money = (v: number) => fmtMoney(t.lang, v);
  const baseParams = { ...rangeQuery(range), creator: creatorFilter?.toString(), type: type === 'all' ? undefined : type };
  const qs = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...baseParams, ...extra })) if (v) p.set(k, v);
    return `/alerts?${p.toString()}`;
  };
  const webhookLive = !!webhookSeen.data && now - Date.parse((webhookSeen.data.value as { at?: string }).at ?? '') < 3 * 86400_000;
  const hint = type === 'all' ? T.typeHints.all
    : type === 'reply' ? T.typeHints.reply(targets.fan_wait_alert_min, targets.ppv_followup_min)
    : type === 'welcome' ? T.typeHints.welcome(targets.welcome_alert_after_min)
    : type === 'followup' ? T.typeHints.followup(targets.followup_after_seen_min)
    : type === 'whales' ? T.typeHints.whales(targets.whale_no_ppv_days)
    : T.typeHints.notes(money(targets.notes_min_spend), money(targets.notes_big_spend));

  const why = (a: Alert) => a.kind === 'ppv_waiting' ? T.why.ppv_waiting(a.extra?.price ? money(Number(a.extra.price)) : null)
    : a.kind === 'whale_no_ppv' ? T.why.whale_no_ppv(a.since ? Math.floor(a.minutes / 1440) : null)
    : a.kind === 'notes_missing' ? T.why.notes_missing(notesMissing.get(key(a))?.length ? notesMissing.get(key(a))!.join(', ') : null)
    : T.why[a.kind as 'fan_waiting' | 'welcome_missing' | 'seen_no_followup'];
  const context = (a: Alert) => {
    const parts: string[] = [];
    if (spend.get(key(a))) parts.push(T.ctx.spent(money(spend.get(key(a))!)));
    if (a.kind === 'whale_no_ppv' && lastFanMsg.has(key(a))) parts.push(T.ctx.lastChat(compactAge(now - Date.parse(lastFanMsg.get(key(a))!))));
    const chatter = a.kind === 'notes_missing' ? chatterOf.get(key(a)) ?? welcomeBy.get(key(a))?.last_chatter_id : welcomeBy.get(key(a))?.last_chatter_id;
    if ((a.kind === 'seen_no_followup' || a.kind === 'welcome_missing' || a.kind === 'notes_missing') && chatter) parts.push(T.ctx.chatter(memberName.get(Number(chatter)) ?? `#${chatter}`));
    return parts.join(' · ');
  };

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
      <FilterLinks base="/alerts" param="creator" current={creatorFilter?.toString() ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
    </div>

    <section className="card notice" id="summary">
      <p className="muted small" style={{ margin: 0 }}>{A.summary} · {t.range.labels[range.key]}</p>
      <p className="summary-line" style={{ margin: '4px 0 0' }}>{A.summaryLine(subsInRange, replied.length)}</p>
    </section>

    <section className="card" id="todo">
      <div className="todo-head">
        <FilterLinks base="/alerts" param="type" current={type === 'all' ? '' : type} params={baseParams}
          options={[{ value: '', label: T.types.all, badge: todos.length ? String(todos.length) : undefined },
            ...TODO_TYPES.map(ty => ({ value: ty, label: T.types[ty], badge: counts[ty] ? String(counts[ty]) : undefined }))]} />
      </div>
      <p className="muted small">{hint}</p>
      {(type === 'all' || type === 'reply') && !webhookLive && <p className="notice small">{A.webhookOff}</p>}
      {shown.length === 0 ? <p className="muted" data-empty="1">{T.allDone}</p> : <div className="table-wrap"><table className="todo-table">
        <thead><tr><th>{T.cols.n}</th><th>{T.cols.task}</th><th>{T.cols.fan}</th><th>{T.cols.creator}</th><th className="num">{T.cols.age}</th><th>{T.cols.context}</th></tr></thead>
        <tbody>{shown.map((a, i) => <tr key={`${a.kind}-${key(a)}`} data-alert={a.kind} data-type={todoTypeOf(a.kind)}>
          <td className="muted">{i + 1}</td>
          <td><span className={`pill level-${a.level}`}>{T.actions[a.kind]}</span><div className="muted small">{why(a)}</div></td>
          <td><FanCell fanId={a.fan_id} fan={names.get(key(a))} creator={creatorOf.get(a.om_account_id)} lang={t.lang} /></td>
          <td>{creatorLabel(creatorOf.get(a.om_account_id))}</td>
          <td className="num">{a.kind === 'whale_no_ppv'
            ? (a.since ? <Age iso={a.since} now={now} lang={t.lang} /> : <span className="muted small">{A.never}</span>)
            : <strong className={a.level === 'bad' && a.kind !== 'notes_missing' ? 'danger-text' : undefined}>{compactAge(a.minutes * 60_000)}</strong>}</td>
          <td className="small">{context(a) || <span className="muted">·</span>}</td>
        </tr>)}</tbody>
      </table></div>}
      {list.length > shown.length && <p className="muted small">{T.showing(shown.length, list.length)}{' '}
        {type === 'all' && TODO_TYPES.filter(ty => counts[ty]).map(ty => <a key={ty} className="link" href={qs({ type: ty })} style={{ marginRight: 8 }}>{T.types[ty]} ({counts[ty]})</a>)}</p>}
    </section>
  </>;
}
