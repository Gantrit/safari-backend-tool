import { requirePage } from '@/components/app-shell';
import { RefreshButton } from '@/components/refresh-button';
import { FilterLinks } from '@/components/filters';
import { FanCell } from '@/components/fan-cell';
import { FanNotes } from '@/components/fan-notes';
import { Ago } from '@/components/local-time';
import { DateRangePicker } from '@/components/date-range';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, creatorLabel, dayKey, loadCreators, requestTime, selectAll } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { insightsDict } from '@/lib/i18n-insights';
import { fmtMoney, fmtNum } from '@/lib/i18n';
import { fanAlerts, isActiveSub, priorityScore, segmentOf, SEGMENTS, type ChatStateRow, type FanSummary, type Segment } from '@/lib/insights';
import { loadFanNames, loadTargets } from '@/lib/settings-data';

export const dynamic = 'force-dynamic';

const LIMIT = 100;
const COLS = 'om_account_id, fan_id, total, sales, tips, sales_count, last_tx_at, last_sale_at, first_purchase_at, first_sub_at, last_sub_at, expires_at, last_sub_type, last_sub_price, spent';
const key = (x: { om_account_id: number; fan_id: string }) => `${x.om_account_id}:${x.fan_id}`;
type Seg = Segment | 'all' | 'waiting' | 'nosale' | 'active';
const SEG_PARAMS: Seg[] = ['all', 'waiting', 'active', 'nosale', ...SEGMENTS];

export default async function Fans({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('fans'), getT(), searchParams]);
  const F = insightsDict(t.lang).fans;
  const A = insightsDict(t.lang).alerts;
  const now = requestTime();
  // Kalender: „Ausgaben im Zeitraum“ als zusätzliche Spalte; Segmente und Priorität beruhen auf allen Ausgaben.
  const range = resolveRange(params, now, APP_TZ, '30d');
  const seg = (SEG_PARAMS as string[]).includes(params.seg ?? '') ? params.seg as Seg : 'all';
  const fc = params.fc && Number.isFinite(Number(params.fc)) ? Number(params.fc) : null;
  const db = await createClient();
  const byCreator = <Q,>(q: Q): Q => fc === null ? q : (q as unknown as { eq: (c: string, v: number) => Q }).eq('om_account_id', fc);
  const targets = await loadTargets(db);
  const summary = () => byCreator(db.from('bt_fan_summary').select(COLS));
  const countQ = () => byCreator(db.from('bt_fan_summary').select('fan_id', { count: 'exact', head: true }));

  const [creators, chats, activeState, top, counts] = await Promise.all([
    loadCreators(db),
    selectAll<ChatStateRow>((a, b) => byCreator(db.from('bt_chat_state').select('om_account_id, fan_id, last_fan_msg_at, last_our_msg_at, last_ppv_sent_at, last_ppv_price')
      .gte('last_fan_msg_at', new Date(now - 24 * 3600_000).toISOString())).range(a, b)),
    db.from('bt_sync_state').select('key, value').like('key', 'active_fans:%'),
    // Kandidaten je nach Filter; Sortierung nach Priorität passiert danach im Code.
    seg === 'trial' || seg === 'nonbuyer'
      ? summary().eq('spent', 0).order('last_sub_at', { ascending: false, nullsFirst: false }).limit(1000)
      : seg === 'whale' ? summary().gte('spent', targets.whale_min_spend).order('spent', { ascending: false }).limit(500)
      : seg === 'big' ? summary().gte('spent', targets.big_spender_min).lt('spent', targets.whale_min_spend).order('spent', { ascending: false }).limit(500)
      : seg === 'buyer' ? summary().gt('spent', 0).lt('spent', targets.big_spender_min).order('spent', { ascending: false }).limit(500)
      : seg === 'nosale' ? summary().gte('spent', targets.big_spender_min).order('spent', { ascending: false }).limit(1000)
      : summary().gt('spent', 0).order('spent', { ascending: false }).limit(400),
    Promise.all([
      countQ().gte('spent', targets.whale_min_spend),
      countQ().gte('spent', targets.big_spender_min).lt('spent', targets.whale_min_spend),
      countQ().gt('spent', 0).lt('spent', targets.big_spender_min),
    ]),
  ]);

  const active = new Set<string>();
  for (const r of (activeState.data ?? []) as { key: string; value: { fan_ids?: string[] } }[]) {
    const acc = Number(r.key.split(':')[1]);
    if (fc !== null && acc !== fc) continue;
    for (const id of r.value.fan_ids ?? []) active.add(`${acc}:${id}`);
  }
  const waiting = new Map(fanAlerts(chats, { ...targets, fan_wait_alert_min: 1, ppv_followup_min: 1 }, now).map(a => [key(a), a]));

  // Wartende und aktive Fans dazuladen, auch wenn sie (noch) nichts ausgegeben haben.
  const extraKeys = [...new Set([...waiting.keys(), ...(seg === 'active' || seg === 'all' ? [...active].slice(0, 600) : [])])];
  const have = new Set(((top.data ?? []) as FanSummary[]).map(key));
  const extra: FanSummary[] = [];
  const missing = extraKeys.filter(k => !have.has(k));
  for (const acc of new Set(missing.map(k => Number(k.split(':')[0])))) {
    const ids = missing.filter(k => k.startsWith(`${acc}:`)).map(k => k.split(':')[1]);
    for (let i = 0; i < ids.length; i += 150) {
      const { data } = await db.from('bt_fan_summary').select(COLS).eq('om_account_id', acc).in('fan_id', ids.slice(i, i + 150));
      extra.push(...((data ?? []) as FanSummary[]));
      // Fans ohne Abo/Transaktion in unseren Daten trotzdem zeigen (z. B. alte Subs, Historie noch nicht geladen).
      const got = new Set((data ?? []).map(d => String(d.fan_id)));
      for (const id of ids.slice(i, i + 150)) if (!got.has(id)) extra.push({ om_account_id: acc, fan_id: id, total: 0, sales: 0, tips: 0, sales_count: 0, last_tx_at: null, last_sale_at: null, first_purchase_at: null, first_sub_at: null, last_sub_at: null, expires_at: null, last_sub_type: null, last_sub_price: null });
    }
  }

  const rows = [...((top.data ?? []) as FanSummary[]), ...extra].map(f => {
    const k = key(f);
    const segment = segmentOf(f, targets);
    const noPpvDays = f.last_sale_at ? Math.floor((now - Date.parse(f.last_sale_at)) / 86400_000) : null;
    const w = waiting.get(k);
    return { f, k, segment, noPpvDays, waitingMin: w?.minutes ?? null, activeChat: active.has(k), score: priorityScore(f, { noPpvDays, waitingMin: w?.minutes ?? null, activeChat: active.has(k) }, targets) };
  }).filter(r => {
    switch (seg) {
      case 'waiting': return r.waitingMin != null;
      case 'active': return r.activeChat;
      case 'nosale': return Number(r.f.sales) + Number(r.f.tips) >= targets.big_spender_min && isActiveSub(r.f, now) && (r.noPpvDays == null || r.noPpvDays >= targets.whale_no_ppv_days);
      case 'all': return true;
      default: return r.segment === seg;
    }
  }).sort((a, b) => b.score - a.score);
  const shownRows = rows.slice(0, LIMIT);

  // Ausgaben im gewählten Zeitraum für die gezeigten Fans
  const inRange = new Map<string, number>();
  const accs = new Set(shownRows.map(r => r.f.om_account_id));
  await Promise.all([...accs].map(async acc => {
    const ids = shownRows.filter(r => r.f.om_account_id === acc).map(r => r.f.fan_id);
    const { data } = await db.from('bt_transactions').select('om_account_id, fan_id, amount, type').eq('om_account_id', acc).in('fan_id', ids)
      .gte('occurred_at', range.fromIso).lte('occurred_at', range.toIso).limit(5000);
    for (const x of (data ?? []) as { om_account_id: number; fan_id: string; amount: number; type: string | null }[]) {
      if (x.type && /subscription/i.test(x.type)) continue;
      inRange.set(key(x), (inRange.get(key(x)) ?? 0) + Number(x.amount));
    }
  }));
  const names = await loadFanNames(db, shownRows.map(r => r.f));
  const creatorOf = new Map(creators.map(c => [c.om_account_id, c]));
  const money = (v: number | null | undefined) => fmtMoney(t.lang, v);
  const hints = F.segHints(targets.whale_min_spend, targets.big_spender_min);
  const [whales, bigs, buyers] = counts.map(c => (typeof c.count === 'number' && Number.isFinite(c.count) ? c.count : null));
  const segCount: Partial<Record<Seg, number | null>> = { whale: whales, big: bigs, buyer: buyers, waiting: waiting.size, active: active.size };
  const baseParams = { ...rangeQuery(range), fc: params.fc, seg: params.seg };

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
      <FilterLinks base="/fans" param="fc" current={params.fc ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
      <FilterLinks base="/fans" param="seg" current={seg === 'all' ? '' : seg} params={baseParams}
        options={[
          { value: '', label: F.filters.all },
          { value: 'waiting', label: F.filters.waiting, badge: waiting.size ? String(waiting.size) : undefined },
          { value: 'active', label: F.filters.active },
          { value: 'nosale', label: F.filters.nosale },
          ...SEGMENTS.map(s => ({ value: s, label: F.segments[s] })),
        ]} />
    </div>

    <section className="kpis">
      {(['whale', 'big', 'buyer'] as Segment[]).map(s => <a key={s} className="kpi" href={`/fans?seg=${s}${params.fc ? `&fc=${params.fc}` : ''}`}>
        <span>{F.segments[s]}</span><strong>{segCount[s] == null ? '—' : fmtNum(t.lang, segCount[s]!)}</strong><small>{hints[s]}</small></a>)}
      <a className="kpi" href={`/fans?seg=waiting${params.fc ? `&fc=${params.fc}` : ''}`}><span>{F.filters.waiting}</span><strong className={waiting.size ? 'danger-text' : undefined}>{waiting.size}</strong><small>{A.sections.waiting}</small></a>
      <a className="kpi" href={`/fans?seg=active${params.fc ? `&fc=${params.fc}` : ''}`}><span>{F.filters.active}</span><strong>{active.size || '—'}</strong><small>OnlyMonsters</small></a>
    </section>

    <section className="card">
      <div className="table-wrap"><table>
        <thead><tr>
          <th>{F.cols.prio}</th><th>{F.cols.fan}</th><th>{F.cols.creator}</th><th>{F.cols.segment}</th><th>{F.cols.status}</th>
          <th className="num">{F.cols.spent}</th><th className="num">{t.range.labels[range.key]}</th><th className="num">{F.cols.ppv}</th><th>{F.cols.lastSale}</th><th>{F.cols.sub}</th>
        </tr></thead>
        <tbody>{shownRows.length === 0 ? <tr><td colSpan={10} className="muted">{F.noRows}</td></tr> : shownRows.map((r, i) => <tr key={r.k} data-segment={r.segment}>
          <td className="muted">{i + 1}</td>
          <td><FanCell fanId={r.f.fan_id} fan={names.get(r.k)} creator={creatorOf.get(r.f.om_account_id)} lang={t.lang} /><FanNotes account={r.f.om_account_id} fan={r.f.fan_id} lang={t.lang} /></td>
          <td>{creatorLabel(creatorOf.get(r.f.om_account_id))}</td>
          <td><span className={`pill seg-${r.segment}`} title={hints[r.segment]}>{F.segments[r.segment]}</span></td>
          <td>{r.waitingMin != null ? <span className="pill level-bad">{F.status.waiting(A.min(r.waitingMin))}</span> : r.activeChat ? <span className="pill level-ok">{F.status.active}</span> : <span className="muted">—</span>}</td>
          <td className="num"><strong>{money(Number(r.f.sales) + Number(r.f.tips))}</strong></td>
          <td className="num">{inRange.has(r.k) ? money(inRange.get(r.k)!) : '—'}</td>
          <td className="num">{money(Number(r.f.sales))} / {money(Number(r.f.tips))}</td>
          <td>{r.f.last_sale_at ? <Ago iso={r.f.last_sale_at} now={now} lang={t.lang} /> : <span className="muted">{A.never}</span>}
            {r.noPpvDays != null && r.noPpvDays >= targets.whale_no_ppv_days && Number(r.f.sales) + Number(r.f.tips) >= targets.big_spender_min && <div className="small danger-text">{targets.whale_no_ppv_days}+ d</div>}</td>
          <td>{r.f.expires_at ? (isActiveSub(r.f, now) ? <span className="ok-text small">{F.status.activeSub}</span> : <span className="muted small">{F.status.expired}</span>) : <span className="muted">—</span>}
            {r.f.first_sub_at && <div className="muted small"><Ago iso={r.f.first_sub_at} now={now} lang={t.lang} /></div>}</td>
        </tr>)}</tbody>
      </table></div>
      {rows.length > LIMIT && <p className="muted small">{F.more(LIMIT)}</p>}
      <p className="muted small">{F.footnote}</p>
    </section>
  </>;
}
