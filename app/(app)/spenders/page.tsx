import { requirePage } from '@/components/app-shell';
import { refreshShownNames } from '@/lib/fan-names';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { FilterLinks } from '@/components/filters';
import { FanCell } from '@/components/fan-cell';
import { FanNotes } from '@/components/fan-notes';
import { LocalTime } from '@/components/local-time';
import { after } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { APP_TZ, creatorLabel, dayKey, loadCreators, requestTime, selectAll } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { spendersDict } from '@/lib/i18n-spenders';
import { fmtMoney, fmtNum } from '@/lib/i18n';
import { loadFanNames, loadNotesFields, loadTargets } from '@/lib/settings-data';
import { buildSpenderRows, needsNotes, notesSummary, spendByFan, topPerCreator, type NotesCheck, type NotesStatus, type SpenderRow, type Tx } from '@/lib/spenders';
import { needsNotesCheck, refreshSpenders } from '@/lib/notes-store';
import { salesSyncedAt } from '@/lib/sync';

export const dynamic = 'force-dynamic';
// Hintergrund: Käufe der letzten Stunden und Notizen der gezeigten Spender aus OnlyMonsters holen.
export const maxDuration = 90;

const LIMIT = 200;
type Filter = 'all' | 'missing' | 'ok';
const PILL: Record<NotesStatus, string> = { ok: 'level-ok', missing: 'level-warn', empty: 'level-bad', unchecked: '', not_required: '' };

export default async function Spenders({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('spenders'), getT(), searchParams]);
  const S = spendersDict(t.lang);
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, 'today');
  const fc = params.fc && Number.isFinite(Number(params.fc)) ? Number(params.fc) : null;
  const filter: Filter = params.notes === 'missing' || params.notes === 'ok' ? params.notes : 'all';
  const db = await createClient();

  const [targets, fields, creators, txs, members] = await Promise.all([
    loadTargets(db),
    loadNotesFields(db),
    loadCreators(db),
    selectAll<Tx>((a, b) => {
      let q = db.from('bt_transactions').select('om_account_id, fan_id, amount, type, occurred_at')
        .gte('occurred_at', range.fromIso).lte('occurred_at', range.toIso).not('fan_id', 'is', null);
      if (fc !== null) q = q.eq('om_account_id', fc);
      return q.order('occurred_at', { ascending: false }).range(a, b);
    }),
    db.from('bt_om_members').select('id, name, custom_name'),
  ]);
  const visible = new Set(creators.map(c => c.om_account_id));
  const spend = spendByFan(txs.filter(x => visible.has(x.om_account_id)));

  // Gesamtausgaben, Notiz-Prüfung und letzter Chatter nur für die Spender im Zeitraum (je Creator in Stücken).
  const lifetime = new Map<string, number>();
  const checks = new Map<string, NotesCheck>();
  const chatterOf = new Map<string, number>();
  await Promise.all([...new Set(spend.map(s => s.om_account_id))].flatMap(acc => {
    const ids = spend.filter(s => s.om_account_id === acc).map(s => s.fan_id);
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150));
    return chunks.map(async chunk => {
      const [sum, chk, chat, welcome] = await Promise.all([
        db.from('bt_fan_summary').select('fan_id, spent').eq('om_account_id', acc).in('fan_id', chunk),
        db.from('bt_fan_notes_check').select('om_account_id, fan_id, filled, missing, note_count, checked_at').eq('om_account_id', acc).in('fan_id', chunk),
        db.from('bt_chat_state').select('fan_id, last_chatter_id').eq('om_account_id', acc).in('fan_id', chunk).not('last_chatter_id', 'is', null),
        db.from('bt_welcome_status').select('fan_id, last_chatter_id').eq('om_account_id', acc).in('fan_id', chunk).not('last_chatter_id', 'is', null),
      ]);
      if (sum.error) throw new Error(sum.error.message);
      for (const r of sum.data ?? []) lifetime.set(`${acc}:${r.fan_id}`, Number(r.spent) || 0);
      for (const r of (chk.data ?? []) as NotesCheck[]) checks.set(`${acc}:${r.fan_id}`, r);
      // Welcome-Chatter nur als Ersatz, wenn der Chat-Stand keinen Chatter kennt.
      for (const r of welcome.data ?? []) chatterOf.set(`${acc}:${r.fan_id}`, Number(r.last_chatter_id));
      for (const r of chat.data ?? []) chatterOf.set(`${acc}:${r.fan_id}`, Number(r.last_chatter_id));
    });
  }));

  const rows = buildSpenderRows(spend, lifetime, checks, fields, targets);
  const summary = notesSummary(rows);
  const listed = filter === 'missing' ? rows.filter(needsNotes) : filter === 'ok' ? rows.filter(r => r.status === 'ok') : rows;
  const shown = listed.slice(0, LIMIT);
  const memberName = new Map(((members.data ?? []) as { id: number; name: string | null; custom_name: string | null }[]).map(m => [Number(m.id), m.custom_name || m.name || `#${m.id}`]));
  const creatorOf = new Map(creators.map(c => [c.om_account_id, c]));
  const perCreator = topPerCreator(rows, creators.filter(c => fc === null || c.om_account_id === fc).map(c => c.om_account_id));
  const tops = perCreator.flatMap(p => (p.top ? [p.top] : []));
  const [names, syncedAt] = await Promise.all([loadFanNames(db, [...shown, ...tops]), salesSyncedAt(createAdminClient())]);
  refreshShownNames([...shown, ...tops], names);

  // Im Hintergrund: Käufe heute nachladen (höchstens alle 10 Min.) und Notizen der gezeigten Pflicht-Spender prüfen,
  // deren Prüfung älter als 30 Min. ist oder vor ihrem letzten Kauf lief. Nur OnlyMonsters-Lesezugriffe, kein Chat wird gelesen.
  const stale = rows.filter(r => r.tier !== 'none' && needsNotesCheck(r.checkedAt, r.lastBuyAt, now, 30)).slice(0, 60);
  const salesOld = !syncedAt || now - Date.parse(syncedAt) > 10 * 60_000;
  const background = !!process.env.ONLYMONSTER_API_KEY && (salesOld || stale.length > 0);
  if (background) after(() => refreshSpenders(createAdminClient(), salesOld, stale));

  const money = (v: number) => fmtMoney(t.lang, v);
  const num = (v: number) => fmtNum(t.lang, v);
  const baseParams = { ...rangeQuery(range), fc: params.fc, notes: filter === 'all' ? undefined : filter };
  const total = rows.reduce((a, r) => a + r.spent, 0);
  const tierText = (r: SpenderRow) => r.tier === 'big' ? S.tier.big(money(targets.notes_big_spend)) : r.tier === 'base' ? S.tier.base(money(targets.notes_min_spend)) : '';
  const statusPill = (r: SpenderRow) => <span className={`pill ${PILL[r.status]}`} data-notes={r.status}>{S.status[r.status]}</span>;

  return <>
    <div className="page-head">
      <div>
        <h1>{S.title}</h1>
        <p className="muted small">{S.intro}</p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/spenders" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={dayKey(now)} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/spenders" param="fc" current={params.fc ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
      <FilterLinks base="/spenders" param="notes" current={filter === 'all' ? '' : filter} params={baseParams}
        options={[{ value: '', label: S.filter.all }, { value: 'missing', label: S.filter.missing, badge: rows.filter(needsNotes).length ? String(rows.filter(needsNotes).length) : undefined }, { value: 'ok', label: S.filter.ok }]} />
    </div>
    <p className="muted small" id="synced">{syncedAt ? <>{S.synced('')}<LocalTime lang={t.lang} iso={syncedAt} withDate /></> : S.synced('—')}
      {background && <> · {S.syncing}</>}</p>

    <section className="kpis">
      <div className="kpi"><span>{S.kpis.spenders}</span><strong>{num(rows.length)}</strong></div>
      <div className="kpi"><span>{S.kpis.revenue}</span><strong>{money(total)}</strong></div>
      <div className="kpi"><span>{S.kpis.needNotes}</span><strong>{num(summary.required)}</strong><small>{S.tier.base(money(targets.notes_min_spend))}</small></div>
      <div className="kpi" data-kpi="notes-complete"><span>{S.kpis.complete}</span><strong>{summary.pct == null ? '—' : `${summary.pct} %`}</strong>
        <small>{S.completeOf(summary.ok, summary.checked)}{summary.unchecked ? ` · ${S.status.unchecked}: ${summary.unchecked}` : ''}</small></div>
      <div className="kpi"><span>{S.kpis.open}</span><strong className={summary.open ? 'danger-text' : undefined}>{num(summary.open)}</strong></div>
    </section>

    <section className="card" id="per-creator">
      <h2>{S.perCreator}</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>{S.cols.creator}</th><th>{S.cols.fan}</th><th className="num">{S.cols.spent}</th><th>{S.cols.notes}</th><th className="num">{S.kpis.spenders}</th></tr></thead>
        <tbody>{perCreator.map(p => <tr key={p.id} data-creator={p.id}>
          <td><strong>{creatorLabel(creatorOf.get(p.id))}</strong></td>
          <td>{p.top ? <FanCell fanId={p.top.fan_id} fan={names.get(p.top.key)} creator={creatorOf.get(p.id)} lang={t.lang} actions={false} /> : <span className="muted">{S.noBuyers}</span>}</td>
          <td className="num">{p.top ? <strong>{money(p.top.spent)}</strong> : <span className="muted">—</span>}</td>
          <td>{p.top ? <>{statusPill(p.top)}{p.top.missing.length > 0 && <div className="muted small">{S.missingFields(p.top.missing.join(', '))}</div>}</> : <span className="muted">—</span>}</td>
          <td className="num">{p.count ? <>{S.buyers(p.count)}<div className="muted small">{money(p.total)}</div></> : <span className="muted">—</span>}</td>
        </tr>)}</tbody>
      </table></div>
    </section>

    <section className="card" id="spenders">
      {shown.length === 0 ? <p className="muted" data-empty="1">{rows.length ? S.noneFilter : S.none}</p> : <div className="table-wrap"><table>
        <thead><tr><th>{S.cols.n}</th><th>{S.cols.fan}</th><th>{S.cols.creator}</th><th className="num">{S.cols.spent}</th><th className="num">{S.cols.lifetime}</th>
          <th>{S.cols.last}</th><th>{S.cols.notes}</th><th>{S.cols.chatter}</th></tr></thead>
        <tbody>{shown.map((r, i) => {
          const chatter = chatterOf.get(r.key);
          return <tr key={r.key} data-status={r.status}>
            <td className="muted">{i + 1}</td>
            <td><FanCell fanId={r.fan_id} fan={names.get(r.key)} creator={creatorOf.get(r.om_account_id)} lang={t.lang} />
              <FanNotes account={r.om_account_id} fan={r.fan_id} lang={t.lang} ai={!!process.env.ANTHROPIC_API_KEY} /></td>
            <td>{creatorLabel(creatorOf.get(r.om_account_id))}</td>
            <td className="num"><strong>{money(r.spent)}</strong><div className="muted small">{S.split(money(r.sales), money(r.tips))}</div></td>
            <td className="num">{money(r.lifetime)}</td>
            <td><LocalTime lang={t.lang} iso={r.lastBuyAt} withDate /></td>
            <td>{statusPill(r)}
              {r.tier !== 'none' && <div className="muted small">{tierText(r)}</div>}
              {r.missing.length > 0 && <div className="small danger-text">{S.missingFields(r.missing.join(', '))}</div>}
              {r.noteCount != null && r.tier !== 'none' && <div className="muted small">{S.notes(r.noteCount)}</div>}</td>
            <td>{chatter != null ? memberName.get(chatter) ?? `#${chatter}` : <span className="muted">—</span>}</td>
          </tr>;
        })}</tbody>
      </table></div>}
      {listed.length > shown.length && <p className="muted small">{shown.length} / {listed.length}</p>}
    </section>
    <p className="muted small">{S.footnote(money(targets.notes_min_spend), money(targets.notes_big_spend))}</p>
  </>;
}
