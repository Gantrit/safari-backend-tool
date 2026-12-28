import { requirePage } from '@/components/app-shell';
import { refreshShownNames } from '@/lib/fan-names';
import { RefreshButton } from '@/components/refresh-button';
import { FilterLinks } from '@/components/filters';
import { FanCell } from '@/components/fan-cell';
import { FanNotes } from '@/components/fan-notes';
import { Age } from '@/components/local-time';
import { DateRangePicker } from '@/components/date-range';
import { after } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { scanPendingChats } from '@/lib/fan-chat-scan';
import { APP_TZ, creatorLabel, dayKey, loadCreators, requestTime, selectAll } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { insightsDict } from '@/lib/i18n-insights';
import { fmtDate, fmtMoney, fmtNum } from '@/lib/i18n';
import { fanAlerts, isActiveSub, lastActiveAt, lastChatOf, priorityScore, segmentOf, SEGMENTS, type ChatStateRow, type FanSummary, type Segment } from '@/lib/insights';
import { historyLoadedSince, loadFanNames, loadTargets } from '@/lib/settings-data';
import { accountParam } from '@/lib/url';

export const dynamic = 'force-dynamic';
// Hintergrund-Lesen der Chats (after) braucht bis zu ~60 s.
export const maxDuration = 90;

const LIMIT = 100;
const COLS = 'om_account_id, fan_id, total, sales, tips, sales_count, last_tx_at, last_sale_at, first_purchase_at, first_sub_at, last_sub_at, expires_at, last_sub_type, last_sub_price, spent, last_purchase_at, last_join_at, first_sub_is_return';
const CHAT_COLS = 'om_account_id, fan_id, last_fan_msg_at, last_our_msg_at, last_ppv_sent_at, last_ppv_price';
const SCAN_COLS = `${CHAT_COLS}, fan_scan_at, scanned_from, scan_complete`;
const key = (x: { om_account_id: number; fan_id: string }) => `${x.om_account_id}:${x.fan_id}`;
// Zwei Filterstufen: Liste (wer gerade dran ist) und Spender-Level (wie viel jemand ausgegeben hat).
type View = 'all' | 'waiting' | 'active' | 'nosale';
const VIEWS: View[] = ['all', 'waiting', 'active', 'nosale'];
const empty = (acc: number, id: string): FanSummary => ({ om_account_id: acc, fan_id: id, total: 0, sales: 0, tips: 0, sales_count: 0, last_tx_at: null, last_sale_at: null, first_purchase_at: null, first_sub_at: null, last_sub_at: null, expires_at: null, last_sub_type: null, last_sub_price: null });

export default async function Fans({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('fans'), getT(), searchParams]);
  const F = insightsDict(t.lang).fans;
  const A = insightsDict(t.lang).alerts;
  const now = requestTime();
  // Kalender: „Ausgaben im Zeitraum“ als zusätzliche Spalte; Segmente und Priorität beruhen auf allen Ausgaben.
  const range = resolveRange(params, now, APP_TZ, '30d');
  // Alte Links (?seg=waiting|active|nosale) landen in der Liste.
  const legacyView = VIEWS.includes(params.seg as View) ? params.seg as View : null;
  const view: View = VIEWS.includes(params.view as View) ? params.view as View : legacyView ?? 'all';
  const seg: Segment | 'all' = (SEGMENTS as string[]).includes(params.seg ?? '') ? params.seg as Segment : 'all';
  const fc = accountParam(params.fc);
  const db = await createClient();
  const byCreator = <Q,>(q: Q): Q => fc === null ? q : (q as unknown as { eq: (c: string, v: number) => Q }).eq('om_account_id', fc);
  const [targets, creators, recentChats, activeState, historySince] = await Promise.all([
    loadTargets(db),
    loadCreators(db),
    selectAll<ChatStateRow>(() => byCreator(db.from('bt_chat_state').select(CHAT_COLS)
      .gte('last_fan_msg_at', new Date(now - 24 * 3600_000).toISOString())), ['om_account_id', 'fan_id']),
    db.from('bt_sync_state').select('key, value').like('key', 'active_fans:%'),
    historyLoadedSince(db),
  ]);
  const summary = () => byCreator(db.from('bt_fan_summary').select(COLS));
  const countQ = () => byCreator(db.from('bt_fan_summary').select('fan_id', { count: 'exact', head: true }));

  // Zählungen laufen parallel zur Kandidatenliste.
  const countsP = Promise.all([
    countQ().gte('spent', targets.whale_min_spend),
    countQ().gte('spent', targets.big_spender_min).lt('spent', targets.whale_min_spend),
    countQ().gt('spent', 0).lt('spent', targets.big_spender_min),
  ]);

  const active = new Set<string>();
  for (const r of (activeState.data ?? []) as { key: string; value: { fan_ids?: string[] } }[]) {
    const acc = Number(r.key.split(':')[1]);
    if (fc !== null && acc !== fc) continue;
    for (const id of r.value.fan_ids ?? []) active.add(`${acc}:${id}`);
  }
  const waiting = new Map(fanAlerts(recentChats, { ...targets, fan_wait_alert_min: 1, ppv_followup_min: 1 }, now).map(a => [key(a), a]));

  // Kandidaten: Liste „wartet“/„aktiv“ = genau diese Fans; sonst nach Spender-Level aus der Datenbank.
  const loadKeys = async (keys: string[]) => {
    const jobs: Promise<FanSummary[]>[] = [];
    for (const acc of new Set(keys.map(k => Number(k.split(':')[0])))) {
      const ids = keys.filter(k => k.startsWith(`${acc}:`)).map(k => k.split(':')[1]);
      for (let i = 0; i < ids.length; i += 150) {
        const part = ids.slice(i, i + 150);
        jobs.push(Promise.resolve(db.from('bt_fan_summary').select(COLS).eq('om_account_id', acc).in('fan_id', part)).then(({ data, error }) => {
          if (error) throw new Error(error.message);
          // Fans ohne Abo/Transaktion in unseren Daten trotzdem zeigen (z. B. alte Subs, Historie noch nicht geladen).
          const got = new Set((data ?? []).map(d => String(d.fan_id)));
          return [...((data ?? []) as FanSummary[]), ...part.filter(id => !got.has(id)).map(id => empty(acc, id))];
        }));
      }
    }
    return (await Promise.all(jobs)).flat();
  };
  const bySeg = () => seg === 'trial' || seg === 'nonbuyer'
    ? summary().eq('spent', 0).order('last_sub_at', { ascending: false, nullsFirst: false }).limit(1000)
    : seg === 'whale' ? summary().gte('spent', targets.whale_min_spend).order('spent', { ascending: false }).limit(1000)
    : seg === 'big' ? summary().gte('spent', targets.big_spender_min).lt('spent', targets.whale_min_spend).order('spent', { ascending: false }).limit(1000)
    : seg === 'buyer' ? summary().gt('spent', 0).lt('spent', targets.big_spender_min).order('spent', { ascending: false }).limit(1000)
    : view === 'nosale' ? summary().gte('spent', targets.big_spender_min).order('spent', { ascending: false }).limit(1000)
    : summary().gt('spent', 0).order('spent', { ascending: false }).limit(400);
  let candidates: FanSummary[];
  if (view === 'waiting') candidates = await loadKeys([...waiting.keys()]);
  else if (view === 'active') candidates = await loadKeys([...active]);
  else {
    // In der Prioritätsliste wartende Fans immer mitnehmen, auch ohne Ausgaben.
    const [res, waitingRows] = await Promise.all([bySeg(), view === 'all' ? loadKeys([...waiting.keys()]) : Promise.resolve([] as FanSummary[])]);
    // Fehler nicht als leere Liste zeigen: error.tsx bietet „Try again“ an.
    if (res.error) throw new Error(res.error.message);
    const top = (res.data ?? []) as FanSummary[];
    const have = new Set(top.map(key));
    const extra = waitingRows.filter(f => !have.has(key(f)));
    candidates = [...top, ...extra];
  }

  const rows = candidates.map(f => {
    const k = key(f);
    const segment = segmentOf(f, targets);
    const spent = Number(f.sales) + Number(f.tips);
    const noPpvDays = f.last_sale_at ? Math.floor((now - Date.parse(f.last_sale_at)) / 86400_000) : null;
    const w = waiting.get(k);
    return { f, k, segment, spent, noPpvDays, waitingMin: w?.minutes ?? null, activeChat: active.has(k), score: priorityScore(f, { noPpvDays, waitingMin: w?.minutes ?? null, activeChat: active.has(k) }, targets) };
  }).filter(r => {
    if (seg !== 'all' && r.segment !== seg) return false;
    if (view === 'nosale') return r.spent >= targets.big_spender_min && isActiveSub(r.f, now) && (r.noPpvDays == null || r.noPpvDays >= targets.whale_no_ppv_days);
    return true;
  }).sort((a, b) => b.score - a.score);
  const shownRows = rows.slice(0, LIMIT);

  // Chat-Stand (letzter Chat, zuletzt aktiv) und Ausgaben im Zeitraum nur für die gezeigten Fans laden.
  const chatOf = new Map<string, ChatStateRow>();
  const inRange = new Map<string, number>();
  const accs = new Set(shownRows.map(r => r.f.om_account_id));
  const [, names, counts] = await Promise.all([
    Promise.all([...accs].map(async acc => {
      const ids = shownRows.filter(r => r.f.om_account_id === acc).map(r => r.f.fan_id);
      const [chats, txs] = await Promise.all([
        db.from('bt_chat_state').select(SCAN_COLS).eq('om_account_id', acc).in('fan_id', ids),
        selectAll<{ om_account_id: number; fan_id: string; amount: number; type: string | null }>(() => db.from('bt_transactions').select('om_account_id, fan_id, amount, type')
          .eq('om_account_id', acc).in('fan_id', ids).gte('occurred_at', range.fromIso).lte('occurred_at', range.toIso), ['id']),
      ]);
      if (chats.error) throw new Error(chats.error.message);
      for (const c of (chats.data ?? []) as ChatStateRow[]) chatOf.set(key(c), c);
      for (const x of txs) {
        if (x.type && /subscription/i.test(x.type)) continue;
        inRange.set(key(x), (inRange.get(key(x)) ?? 0) + Number(x.amount));
      }
    })),
    loadFanNames(db, shownRows.map(r => r.f)),
    countsP,
  ]);
  refreshShownNames(shownRows.map(r => r.f), names);
  // Chats der gezeigten Fans, die noch nie gelesen wurden: nach der Antwort im Hintergrund lesen (nächster Aufruf zeigt den Wert).
  const pending = shownRows.filter(r => !chatOf.get(r.k)?.fan_scan_at && !chatOf.get(r.k)?.last_fan_msg_at).map(r => ({ om_account_id: r.f.om_account_id, fan_id: r.f.fan_id }));
  if (pending.length && process.env.ONLYMONSTER_API_KEY) after(() => scanPendingChats(createAdminClient(), pending));
  const creatorOf = new Map(creators.map(c => [c.om_account_id, c]));
  const money = (v: number | null | undefined) => fmtMoney(t.lang, v);
  const day = (iso: string) => fmtDate(t.lang, dayKey(iso));
  const hints = F.segHints(targets.whale_min_spend, targets.big_spender_min);
  const [whales, bigs, buyers] = counts.map(c => (typeof c.count === 'number' && Number.isFinite(c.count) ? c.count : null));
  const segCount: Partial<Record<Segment, number | null>> = { whale: whales, big: bigs, buyer: buyers };
  const since = historySince ? day(historySince) : null;
  const baseParams = { ...rangeQuery(range), fc: fc?.toString(), seg: seg === 'all' ? undefined : seg, view: view === 'all' ? undefined : view };
  const listHint = view === 'nosale' ? F.listHints.nosale(targets.whale_no_ppv_days) : F.listHints[view];

  return <>
    <div className="page-head">
      <div>
        <h1>{F.title}</h1>
        <p className="muted small">{F.intro}</p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/fans" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={dayKey(now)} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/fans" param="fc" current={fc?.toString() ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
    </div>

    <section className="kpis">
      {(['whale', 'big', 'buyer'] as Segment[]).map(s => <a key={s} className="kpi" href={`/fans?seg=${s}${fc ? `&fc=${fc}` : ''}`}>
        <span>{F.segments[s]}</span><strong>{segCount[s] == null ? '—' : fmtNum(t.lang, segCount[s]!)}</strong><small>{hints[s]} · {F.allTime(since)}</small></a>)}
      <a className="kpi" href={`/fans?view=waiting${fc ? `&fc=${fc}` : ''}`}><span>{F.filters.waiting}</span><strong className={waiting.size ? 'danger-text' : undefined}>{waiting.size}</strong><small>{A.sections.waiting}</small></a>
      <a className="kpi" href={`/fans?view=active${fc ? `&fc=${fc}` : ''}`}><span>{F.filters.active}</span><strong>{active.size ? fmtNum(t.lang, active.size) : '—'}</strong><small>OnlyMonsters</small></a>
    </section>

    <section className="card">
      <div className="fan-steps">
        <div className="fan-step" data-step="list">
          <span className="step-label">{F.steps.list}</span>
          <FilterLinks base="/fans" param="view" current={view === 'all' ? '' : view} params={baseParams}
            options={VIEWS.map(v => ({
              value: v === 'all' ? '' : v, label: v === 'active' && active.size ? `${F.filters[v]} · ${fmtNum(t.lang, active.size)}` : F.filters[v],
              badge: v === 'waiting' && waiting.size ? String(waiting.size) : undefined,
            }))} />
          <span className="muted small">{listHint}</span>
        </div>
        <div className="fan-step" data-step="spender">
          <span className="step-label">{F.steps.spender}</span>
          <FilterLinks base="/fans" param="seg" current={seg === 'all' ? '' : seg} params={baseParams}
            options={[{ value: '', label: F.spenderAll }, ...SEGMENTS.map(s => ({ value: s, label: segCount[s] != null ? `${F.segments[s]} · ${fmtNum(t.lang, segCount[s]!)}` : F.segments[s] }))]} />
          {seg !== 'all' && <span className="muted small">{hints[seg]} · {F.allTime(since)}</span>}
        </div>
      </div>
      <div className="table-wrap"><table>
        <thead><tr>
          <th>{F.cols.prio}</th><th>{F.cols.fan}</th><th>{F.cols.creator}</th><th>{F.cols.segment}</th>
          <th className="num">{F.cols.spent}</th><th className="num">{t.range.labels[range.key]}</th><th className="num">{F.cols.ppv}</th><th>{F.cols.lastSale}</th>
          <th>{F.cols.lastChat}</th><th>{F.cols.lastActive}</th><th>{F.cols.sub}</th>
        </tr></thead>
        <tbody>{shownRows.length === 0 ? <tr><td colSpan={11} className="muted">{F.noRows}</td></tr> : shownRows.map((r, i) => {
          const chat = chatOf.get(r.k);
          const lastChat = lastChatOf(chat);
          const lastActive = lastActiveAt(r.f, chat);
          const subActive = r.f.expires_at ? isActiveSub(r.f, now) : null;
          return <tr key={r.k} data-segment={r.segment} data-waiting={r.waitingMin != null ? '1' : undefined}>
            <td className="muted">{i + 1}</td>
            <td><FanCell fanId={r.f.fan_id} fan={names.get(r.k)} creator={creatorOf.get(r.f.om_account_id)} lang={t.lang} /><FanNotes account={r.f.om_account_id} fan={r.f.fan_id} lang={t.lang} ai={!!process.env.ANTHROPIC_API_KEY} /></td>
            <td>{creatorLabel(creatorOf.get(r.f.om_account_id))}</td>
            <td><span className={`pill seg-${r.segment}`} title={hints[r.segment]}>{F.segments[r.segment]}</span></td>
            <td className="num"><strong>{money(r.spent)}</strong></td>
            <td className="num">{inRange.has(r.k) ? money(inRange.get(r.k)!) : '—'}</td>
            <td className="num">{money(Number(r.f.sales))} / {money(Number(r.f.tips))}</td>
            <td>{r.f.last_sale_at ? <Age iso={r.f.last_sale_at} now={now} lang={t.lang} /> : <span className="muted">{A.never}</span>}
              {r.noPpvDays != null && r.noPpvDays >= targets.whale_no_ppv_days && r.spent >= targets.big_spender_min && <div className="small danger-text">{targets.whale_no_ppv_days}+ d</div>}</td>
            <td data-col="last-chat">
              {r.waitingMin != null && <div><span className="pill level-bad">{F.status.waiting(A.min(r.waitingMin))}</span></div>}
              {lastChat.kind === 'at' ? <Age iso={lastChat.iso} now={now} lang={t.lang} title={F.status.lastChatHint} />
                : lastChat.kind === 'older' ? <Age iso={lastChat.iso} now={now} lang={t.lang} plus title={F.status.olderHint} />
                : lastChat.kind === 'never' ? <span className="muted small" title={F.status.neverHint}>{F.status.never}</span>
                : <span className="muted small" title={F.status.pendingHint}>{F.status.pending}</span>}
            </td>
            <td data-col="last-active">{lastActive ? <Age iso={lastActive} now={now} lang={t.lang} /> : <span className="muted small" title={F.status.pendingHint}>{F.status.pending}</span>}</td>
            <td data-col="sub">
              {r.f.first_sub_at && !r.f.first_sub_is_return
                ? <span>{day(r.f.first_sub_at)} <span className="muted small">· <Age iso={r.f.first_sub_at} now={now} lang={t.lang} /></span></span>
                : (r.f.first_sub_at || since)
                  // Erstes Abo liegt vor der geladenen Historie (Rückkehrer-Abo oder nur Käufe/Verlängerungen bekannt).
                  ? <span title={F.status.beforeHint}>{F.status.before(r.f.first_sub_is_return && r.f.first_sub_at ? day(r.f.first_sub_at) : since!)}</span>
                  : <span className="muted">—</span>}
              {subActive === false && <div className="small danger-text">{F.status.noSub}</div>}
              {subActive === true && <div className="small ok-text">{F.status.activeSub}</div>}
            </td>
          </tr>;
        })}</tbody>
      </table></div>
      {rows.length > LIMIT && <p className="muted small">{F.more(LIMIT)}</p>}
      <p className="muted small">{F.footnote}</p>
    </section>
  </>;
}
