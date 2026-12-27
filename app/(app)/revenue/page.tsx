import { requirePage } from '@/components/app-shell';
import { refreshShownNames } from '@/lib/fan-names';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { FilterLinks } from '@/components/filters';
import { FanCell } from '@/components/fan-cell';
import { Ago } from '@/components/local-time';
import { Donut } from '@/components/charts';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, creatorLabel, dayKey, loadCreators, pct, requestTime, selectAll } from '@/lib/data';
import { addDays, resolveRange, rangeQuery } from '@/lib/range';
import { dayStartUtc } from '@/lib/time';
import { getT } from '@/lib/i18n-server';
import { insightsDict } from '@/lib/i18n-insights';
import { fmtMoney, fmtNum, fmtShortDay } from '@/lib/i18n';
import { classifySub, SUB_KINDS } from '@/lib/subs';
import { conversion, revenueSplit, SOURCES, topSpenders, weeklyCohorts, type SubRow, type TxRow } from '@/lib/insights';
import { historyLoadedSince, loadFanNames, loadTargets } from '@/lib/settings-data';

// Zeit für das Nachladen der Fan-Namen im Hintergrund (nach der Antwort).
export const maxDuration = 90;

export const dynamic = 'force-dynamic';

const COLORS: Record<string, string> = { messages: 'var(--violet)', tips: 'var(--teal)', subscriptions: 'var(--pink)', posts: 'var(--blue)', streams: 'var(--amber)', other: 'var(--muted)' };
const key = (x: { om_account_id: number; fan_id: string }) => `${x.om_account_id}:${x.fan_id}`;
const kindOf = (s: SubRow) => classifySub({ price_gross: s.price_gross ?? null, type: s.type, action: s.action });

export default async function Revenue({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('revenue'), getT(), searchParams]);
  const R = insightsDict(t.lang).revenue;
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, '7d');
  const fc = params.fc && Number.isFinite(Number(params.fc)) ? Number(params.fc) : null;
  const db = await createClient();
  const byCreator = <Q,>(q: Q): Q => fc === null ? q : (q as unknown as { eq: (c: string, v: number) => Q }).eq('om_account_id', fc);
  const targets = await loadTargets(db);
  // Kohorten: mindestens die letzten 8 Wochen, damit Wochen vergleichbar sind.
  const today = dayKey(now);
  const cohortFrom = range.days.length >= 28 ? range.fromDay : addDays(today, -55);
  const cohortFromIso = dayStartUtc(cohortFrom, APP_TZ).toISOString();
  const earliest = cohortFromIso < range.fromIso ? cohortFromIso : range.fromIso;

  const [creators, txs, subs, historySince] = await Promise.all([
    loadCreators(db),
    selectAll<TxRow>((a, b) => byCreator(db.from('bt_transactions').select('om_account_id, fan_id, amount, type, occurred_at')
      .gte('occurred_at', earliest)).order('occurred_at').range(a, b)),
    selectAll<SubRow>((a, b) => byCreator(db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at, expires_at, price_gross, action, type')
      .gte('subscribed_at', earliest).eq('action', 'subscribe')).order('subscribed_at').range(a, b)),
    historyLoadedSince(db),
  ]);
  const rangeTx = txs.filter(x => x.occurred_at >= range.fromIso && x.occurred_at <= range.toIso);

  // Erstes Abo je Fan (alle geladenen Abos) für „neu vs. alt“
  const fanKeys = [...new Map(rangeTx.filter(x => x.fan_id).map(x => [`${x.om_account_id}:${x.fan_id}`, { om_account_id: x.om_account_id, fan_id: x.fan_id! }])).values()];
  const firstSub = new Map<string, string>();
  await Promise.all([...new Set(fanKeys.map(k => k.om_account_id))].map(async acc => {
    const ids = fanKeys.filter(k => k.om_account_id === acc).map(k => k.fan_id);
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150));
    await Promise.all(chunks.map(async chunk => {
      const { data, error } = await db.from('bt_fan_summary').select('om_account_id, fan_id, first_sub_at').eq('om_account_id', acc).in('fan_id', chunk);
      if (error) throw new Error(error.message);
      for (const f of (data ?? []) as { om_account_id: number; fan_id: string; first_sub_at: string | null }[]) if (f.first_sub_at) firstSub.set(key(f), f.first_sub_at);
    }));
  }));
  const split = revenueSplit(rangeTx, firstSub, 30);
  const top = topSpenders(rangeTx, 15);
  const names = await loadFanNames(db, top);
  refreshShownNames(top, names);
  const creatorOf = new Map(creators.map(c => [c.om_account_id, c]));

  const opts = { days: targets.trial_buy_days, bigMin: targets.big_spender_min, lowMax: targets.low_spender_max, now };
  const newSubs = subs.filter(s => s.subscribed_at >= range.fromIso && s.subscribed_at <= range.toIso);
  const conv = conversion(newSubs, txs, opts);
  const byKind = SUB_KINDS.map(k => ({ k, ...conversion(newSubs.filter(s => kindOf(s) === k), txs, opts) })).filter(x => x.subs > 0);
  const cohorts = weeklyCohorts(subs.filter(s => s.subscribed_at >= cohortFromIso && kindOf(s) !== 'paid'), txs, iso => dayKey(iso), opts);
  const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const firstBuy = median(conv.firstBuyHours);

  const money = (v: number | null | undefined) => fmtMoney(t.lang, v);
  const num = (v: number | null | undefined) => fmtNum(t.lang, v);
  const per100 = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const baseParams = { ...rangeQuery(range), fc: params.fc };

  return <>
    <div className="page-head">
      <div>
        <h1>{R.title}</h1>
        <p className="muted small">{R.intro}</p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/revenue" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={today} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/revenue" param="fc" current={params.fc ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
    </div>

    <section className="two-col">
      <div className="card">
        <h2>{R.bySource}</h2>
        <div className="split">
          <Donut label={R.bySource} parts={SOURCES.map(s => ({ name: R.sources[s], value: split.bySource[s].total, color: COLORS[s] }))} />
          <div className="table-wrap"><table>
            <thead><tr><th>{R.cols.source}</th><th className="num">{R.cols.total}</th><th className="num">{R.cols.share}</th><th className="num">{R.cols.fresh}</th><th className="num">{R.cols.old}</th></tr></thead>
            <tbody>{SOURCES.filter(s => split.bySource[s].count > 0).map(s => <tr key={s}>
              <td><i className="dot" style={{ background: COLORS[s], display: 'inline-block', width: 8, height: 8, borderRadius: 4, marginRight: 6 }} />{R.sources[s]}</td>
              <td className="num"><strong>{money(split.bySource[s].total)}</strong></td><td className="num">{pct(split.bySource[s].total, split.total)}</td>
              <td className="num">{money(split.bySource[s].fresh)}</td><td className="num">{money(split.bySource[s].old)}</td></tr>)}
              <tr><td><strong>{t.common.total}</strong></td><td className="num"><strong>{money(split.total)}</strong></td><td /><td className="num">{money(split.fresh)}</td><td className="num">{money(split.old)}</td></tr>
            </tbody>
          </table></div>
        </div>
      </div>
      <div className="card">
        <h2>{R.newVsOld}</h2>
        <div className="kpis" style={{ marginBottom: 0 }}>
          <div className="kpi"><span>{R.newSubs}</span><strong>{money(split.fresh)}</strong><small>{pct(split.fresh, split.total)} · {R.newHint}</small></div>
          <div className="kpi"><span>{R.oldSubs}</span><strong>{money(split.old)}</strong><small>{pct(split.old, split.total)} · {R.oldHint}</small></div>
        </div>
        {historySince && <p className="muted small">{insightsDict(t.lang).insights.historyNote(historySince.slice(0, 10))}</p>}
      </div>
    </section>

    <section className="card">
      <h2>{R.top}</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>#</th><th>{R.topCols.fan}</th><th>{R.topCols.creator}</th><th>{R.topCols.group}</th><th className="num">{R.topCols.total}</th><th className="num">{R.topCols.ppv}</th><th className="num">{R.topCols.tips}</th><th className="num">{R.topCols.count}</th><th>{R.topCols.last}</th></tr></thead>
        <tbody>{top.length === 0 ? <tr><td colSpan={9} className="muted">—</td></tr> : top.map((f, i) => {
          const first = firstSub.get(key(f));
          const isNew = !!first && now - Date.parse(first) <= 30 * 86400_000;
          return <tr key={key(f)}>
            <td className="muted">{i + 1}</td>
            <td><FanCell fanId={f.fan_id} fan={names.get(key(f))} creator={creatorOf.get(f.om_account_id)} lang={t.lang} /></td>
            <td>{creatorLabel(creatorOf.get(f.om_account_id))}</td>
            <td>{isNew ? <><span className="pill level-ok">{R.newTag}</span>{f.total >= targets.low_spender_max && <div className="muted small">{R.grow}</div>}</> : <span className="pill">{R.oldTag}</span>}</td>
            <td className="num"><strong>{money(f.total)}</strong></td><td className="num">{money(f.sales)}</td><td className="num">{money(f.tips)}</td><td className="num">{f.count}</td>
            <td><Ago iso={f.last} now={now} lang={t.lang} /></td>
          </tr>;
        })}</tbody>
      </table></div>
    </section>

    <section className="card" id="newsubs">
      <h2>{R.analysis}</h2>
      <p className="muted small">{R.analysisIntro}</p>
      <div className="kpis">
        <div className="kpi"><span>{R.k.subs}</span><strong>{num(conv.subs)}</strong><small>{t.range.labels[range.key]}</small></div>
        <div className="kpi"><span>{R.k.buyers}</span><strong>{num(conv.buyers)}</strong><small>{R.within(targets.trial_buy_days)}</small></div>
        <div className="kpi"><span>{R.k.ratio}</span><strong className={conv.subs && per100(conv.buyers, conv.subs)! < targets.trial_buy_rate_min ? 'danger-text' : undefined}>{per100(conv.buyers, conv.subs) == null ? '—' : `${per100(conv.buyers, conv.subs)} %`}</strong><small>{insightsDict(t.lang).messages.target(targets.trial_buy_rate_min)}</small></div>
        <div className="kpi"><span>{R.k.revenue}</span><strong>{money(conv.revenue)}</strong><small>{conv.subs ? `Ø ${money(conv.revenue / conv.subs)}` : '—'}</small></div>
        <div className="kpi"><span>{R.k.big}</span><strong>{num(conv.big)}</strong><small>{R.bigHint(targets.big_spender_min)} · {pct(conv.big, conv.subs)}</small></div>
        <div className="kpi"><span>{R.k.low}</span><strong>{num(conv.low)}</strong><small>{R.lowHint(targets.low_spender_max)} · {pct(conv.low, conv.subs)}</small></div>
        <div className="kpi"><span>{R.k.active}</span><strong>{conv.active + conv.expired ? num(conv.active) : '—'}</strong><small>{R.k.expired}: {conv.active + conv.expired ? num(conv.expired) : '—'}</small></div>
        <div className="kpi"><span>{R.k.firstBuy}</span><strong>{firstBuy == null ? '—' : R.hours(firstBuy)}</strong><small>{conv.firstBuyHours.length} ×</small></div>
      </div>
      {byKind.length > 0 && <>
        <h2>{R.byKind}</h2>
        <div className="table-wrap"><table>
          <thead><tr><th /><th className="num">{R.k.subs}</th><th className="num">{R.k.buyers}</th><th className="num">{R.k.ratio}</th><th className="num">{R.k.revenue}</th><th className="num">{R.k.big}</th></tr></thead>
          <tbody>{byKind.map(k => <tr key={k.k}><td>{R.kinds[k.k]}</td><td className="num">{num(k.subs)}</td><td className="num">{num(k.buyers)}</td><td className="num">{per100(k.buyers, k.subs)} %</td><td className="num">{money(k.revenue)}</td><td className="num">{num(k.big)}</td></tr>)}</tbody>
        </table></div>
      </>}
    </section>

    <section className="card" id="cohorts">
      <h2>{R.cohorts}</h2>
      <p className="muted small">{R.cohortIntro(targets.trial_buy_days)}</p>
      <div className="table-wrap"><table>
        <thead><tr><th>{R.cohortCols.week}</th><th className="num">{R.cohortCols.subs}</th><th className="num">{R.cohortCols.buyers}</th><th className="num">{R.cohortCols.per100}</th><th className="num">{R.cohortCols.target}</th><th className="num">{R.cohortCols.revenue}</th><th className="num">{R.cohortCols.big}</th><th /></tr></thead>
        <tbody>{cohorts.length === 0 ? <tr><td colSpan={8} className="muted">—</td></tr> : cohorts.map(c => { const p = per100(c.buyers, c.subs); return <tr key={c.week}>
          <td>{fmtShortDay(t.lang, c.week)} – {fmtShortDay(t.lang, addDays(c.week, 6))}</td><td className="num">{num(c.subs)}</td><td className="num">{num(c.buyers)}</td>
          <td className="num"><strong className={p != null && !c.maturing && p < targets.trial_buy_rate_min ? 'danger-text' : p != null && p >= targets.trial_buy_rate_min ? 'ok-text' : undefined}>{p == null ? '—' : p}</strong></td>
          <td className="num muted">{targets.trial_buy_rate_min}</td><td className="num">{money(c.revenue)}</td><td className="num">{num(c.big)}</td>
          <td>{c.maturing && <span className="pill small">{R.maturing}</span>}</td>
        </tr>; })}</tbody>
      </table></div>
      <p className="muted small">{R.footnote}</p>
    </section>
  </>;
}
