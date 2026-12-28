import { requirePage } from '@/components/app-shell';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { FilterLinks } from '@/components/filters';
import { LocalTime } from '@/components/local-time';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, creatorLabel, dayKey, loadCreators, requestTime, selectAll } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { insightsDict } from '@/lib/i18n-insights';
import { fmtMoney, fmtNum, fmtShortDay } from '@/lib/i18n';
import { weekStart } from '@/lib/insights';
import { loadTargets } from '@/lib/settings-data';
import { accountParam } from '@/lib/url';

export const dynamic = 'force-dynamic';

type Mass = { om_account_id: number; kind: 'mass' | 'priority'; id: string; name: string | null; text: string | null; price_gross: number | null; status: string | null; created_at: string; sent: number | null; viewed: number | null; replied: number | null; purchased: number | null; purchased_gross: number | null };
const SORTS = ['revenue', 'rate', 'views', 'worst', 'recent'] as const;
type Sort = (typeof SORTS)[number];
const rate = (a: number | null, b: number | null) => (a != null && b ? a / b : -1);

export default async function Messages({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('messages'), getT(), searchParams]);
  const M = insightsDict(t.lang).messages;
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, '7d');
  const fc = accountParam(params.fc);
  const kind = params.kind === 'mass' || params.kind === 'priority' ? params.kind : 'all';
  const sort: Sort = (SORTS as readonly string[]).includes(params.sort ?? '') ? params.sort as Sort : 'revenue';
  const db = await createClient();
  const [creators, targets, rows] = await Promise.all([
    loadCreators(db),
    loadTargets(db),
    selectAll<Mass>(() => {
      let q = db.from('bt_mass_messages').select('om_account_id, kind, id, name, text, price_gross, status, created_at, sent, viewed, replied, purchased, purchased_gross')
        .gte('created_at', range.fromIso).lte('created_at', range.toIso);
      if (fc !== null) q = q.eq('om_account_id', fc);
      if (kind !== 'all') q = q.eq('kind', kind);
      return q.order('created_at', { ascending: false });
    }, ['om_account_id', 'kind', 'id']),
  ]);
  const creatorOf = new Map(creators.map(c => [c.om_account_id, c]));
  const sum = (list: Mass[], f: (m: Mass) => number | null) => list.reduce((a, m) => a + (Number(f(m)) || 0), 0);
  const withViews = rows.filter(m => m.viewed != null);
  const total = { sent: sum(rows, m => m.sent), bought: sum(rows, m => m.purchased), revenue: sum(rows, m => m.purchased_gross), viewed: sum(withViews, m => m.viewed), viewBase: sum(withViews, m => m.sent) };
  const viewRate = total.viewBase ? (total.viewed / total.viewBase) * 100 : null;
  const buyRate = total.sent ? (total.bought / total.sent) * 100 : null;

  const sorted = [...rows].sort((a, b) => {
    switch (sort) {
      case 'rate': return rate(b.purchased, b.sent) - rate(a.purchased, a.sent);
      case 'views': return rate(b.viewed, b.sent) - rate(a.viewed, a.sent);
      case 'worst': return (Number(a.purchased_gross) || 0) - (Number(b.purchased_gross) || 0) || (b.sent ?? 0) - (a.sent ?? 0);
      case 'recent': return Date.parse(b.created_at) - Date.parse(a.created_at);
      default: return (Number(b.purchased_gross) || 0) - (Number(a.purchased_gross) || 0) || rate(b.purchased, b.sent) - rate(a.purchased, a.sent);
    }
  });

  // Wochenweise je Creator (Tan: Skripte wöchentlich vergleichen, nicht täglich)
  const weeks = new Map<string, Mass[]>();
  for (const m of rows) { const k = `${weekStart(dayKey(m.created_at))}|${m.om_account_id}`; (weeks.get(k) ?? weeks.set(k, []).get(k)!).push(m); }
  const weekRows = [...weeks.entries()].map(([k, list]) => { const [week, acc] = k.split('|'); const wv = list.filter(m => m.viewed != null); return { week, acc: Number(acc), n: list.length, sent: sum(list, m => m.sent), viewed: sum(wv, m => m.viewed), viewBase: sum(wv, m => m.sent), bought: sum(list, m => m.purchased), revenue: sum(list, m => m.purchased_gross) }; })
    .sort((a, b) => (a.week < b.week ? 1 : a.week > b.week ? -1 : b.revenue - a.revenue));

  const money = (v: number | null | undefined) => fmtMoney(t.lang, v);
  const num = (v: number | null | undefined) => fmtNum(t.lang, v);
  // Raten mit einer Nachkommastelle: Mass-Message-Raten liegen oft unter 1 %.
  const pctOrDash = (a: number | null, b: number | null) => (a == null || !b ? '—' : `${Math.round((a / b) * 1000) / 10} %`);
  const fine = (v: number | null) => (v == null ? '—' : `${Math.round(v * 10) / 10} %`);
  const baseParams = { ...rangeQuery(range), fc: fc?.toString(), kind: params.kind, sort: params.sort };

  return <>
    <div className="page-head">
      <div>
        <h1>{M.title}</h1>
        <p className="muted small">{M.intro}</p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/messages" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={dayKey(now)} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/messages" param="fc" current={fc?.toString() ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
      <FilterLinks base="/messages" param="kind" current={kind === 'all' ? '' : kind} params={baseParams}
        options={[{ value: '', label: M.kinds.all }, { value: 'mass', label: M.kinds.mass }, { value: 'priority', label: M.kinds.priority }]} />
      <FilterLinks base="/messages" param="sort" current={sort === 'revenue' ? '' : sort} params={baseParams}
        options={SORTS.map(s => ({ value: s === 'revenue' ? '' : s, label: M.sort[s] }))} />
    </div>

    <section className="kpis">
      <div className="kpi"><span>{M.kpis.sent}</span><strong>{num(total.sent)}</strong><small>{rows.length} ×</small></div>
      <div className="kpi"><span>{M.kpis.viewRate}</span><strong className={viewRate != null && viewRate < targets.mass_view_rate_min ? 'danger-text' : undefined}>{fine(viewRate)}</strong><small>{num(total.viewed)} · {M.target(targets.mass_view_rate_min)}</small></div>
      <div className="kpi"><span>{M.kpis.buyRate}</span><strong className={buyRate != null && buyRate < targets.mass_purchase_rate_min ? 'danger-text' : undefined}>{fine(buyRate)}</strong><small>{num(total.bought)} · {M.target(targets.mass_purchase_rate_min)}</small></div>
      <div className="kpi"><span>{M.kpis.revenue}</span><strong>{money(total.revenue)}</strong><small>{total.bought ? `Ø ${money(total.revenue / total.bought)}` : '—'}</small></div>
    </section>

    <section className="card">
      <div className="table-wrap"><table>
        <thead><tr><th>#</th><th>{M.cols.text}</th><th>{M.cols.creator}</th><th className="num">{M.cols.price}</th><th className="num">{M.cols.sent}</th><th className="num">{M.cols.viewRate}</th>
          <th className="num">{M.cols.replied}</th><th className="num">{M.cols.bought}</th><th className="num">{M.cols.buyRate}</th><th className="num">{M.cols.revenue}</th><th>{M.cols.at}</th></tr></thead>
        <tbody>{sorted.length === 0 ? <tr><td colSpan={11} className="muted">{M.noRows}</td></tr> : sorted.slice(0, 200).map((m, i) => <tr key={`${m.kind}-${m.om_account_id}-${m.id}`}>
          <td className="muted">{i + 1}</td>
          <td className="text-cell">{m.name && <strong>{m.name}<br /></strong>}<span className={m.name ? 'muted small' : undefined}>{(m.text || '—').slice(0, 160)}</span>
            <div className="muted small">{m.kind === 'priority' ? M.kinds.priority : M.kinds.mass}{m.status && m.status !== 'done' && m.status !== 'sent' ? ` · ${m.status}` : ''}</div></td>
          <td>{creatorLabel(creatorOf.get(m.om_account_id))}</td>
          <td className="num">{Number(m.price_gross) > 0 ? money(Number(m.price_gross)) : <span className="muted">{M.free}</span>}</td>
          <td className="num">{num(m.sent)}</td>
          <td className="num">{pctOrDash(m.viewed, m.sent)}</td>
          <td className="num">{m.replied == null ? '—' : num(m.replied)}</td>
          <td className="num">{num(m.purchased)}</td>
          <td className="num">{pctOrDash(m.purchased, m.sent)}</td>
          <td className="num"><strong>{money(Number(m.purchased_gross) || 0)}</strong></td>
          <td><LocalTime lang={t.lang} iso={m.created_at} withDate /></td>
        </tr>)}</tbody>
      </table></div>
    </section>

    {weekRows.length > 0 && <section className="card">
      <h2>{M.perWeek}</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>{insightsDict(t.lang).revenue.cohortCols.week}</th><th>{M.cols.creator}</th><th className="num">#</th><th className="num">{M.cols.sent}</th><th className="num">{M.cols.viewRate}</th><th className="num">{M.cols.bought}</th><th className="num">{M.cols.buyRate}</th><th className="num">{M.cols.revenue}</th></tr></thead>
        <tbody>{weekRows.map(w => <tr key={`${w.week}-${w.acc}`}>
          <td>{fmtShortDay(t.lang, w.week)}</td><td>{creatorLabel(creatorOf.get(w.acc))}</td><td className="num">{w.n}</td><td className="num">{num(w.sent)}</td>
          <td className="num">{pctOrDash(w.viewed, w.viewBase)}</td><td className="num">{num(w.bought)}</td><td className="num">{pctOrDash(w.bought, w.sent)}</td><td className="num"><strong>{money(w.revenue)}</strong></td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    <p className="muted small">{M.footnote}</p>
  </>;
}
