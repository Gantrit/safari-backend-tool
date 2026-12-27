import { requirePage } from '@/components/app-shell';
import { refreshShownNames } from '@/lib/fan-names';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { FilterLinks } from '@/components/filters';
import { LocalTime } from '@/components/local-time';
import { FanCell } from '@/components/fan-cell';
import { AiFields, AiSummaryButton } from '@/components/fan-notes';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, creatorLabel, dayKey, loadCreators, requestTime, selectAll } from '@/lib/data';
import { loadFanNames } from '@/lib/settings-data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { fmtNum } from '@/lib/i18n';
import { noteToText } from '@/lib/targets';

// Zeit für das Nachladen der Fan-Namen im Hintergrund (nach der Antwort).
export const maxDuration = 90;

export const dynamic = 'force-dynamic';

type NoteRow = {
  id: string; om_account_id: number; fan_id: string; source: 'om' | 'ai' | 'manual'; title: string | null; note: string; summary: string | null;
  fields: { label: string; value: string }[] | null; pinned: boolean; created_by: string | null; message_count: number | null;
  created_at: string; updated_at: string;
};

// Notizen je Fan: eigene KI-Zusammenfassungen und aus OnlyMonsters kopierte Fan-Notizen (Tan 7.12.: „collecten“).
export default async function Notes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, t, params] = await Promise.all([requirePage('notes'), getT(), searchParams]);
  const N = t.notes.page;
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, '30d');
  const fc = params.fc && Number.isFinite(Number(params.fc)) ? Number(params.fc) : null;
  const src = params.src === 'ai' || params.src === 'om' || params.src === 'manual' ? params.src : 'all';
  const view = params.view === 'all' ? 'all' : 'latest';
  const q = (params.q ?? '').trim().slice(0, 80);
  const db = await createClient();
  const [creators, rows] = await Promise.all([
    loadCreators(db),
    selectAll<NoteRow>((a, b) => {
      // Zeitraum nach letzter Änderung: in OM bearbeitete Notizen zählen am Tag der Änderung.
      let query = db.from('bt_fan_notes').select('id, om_account_id, fan_id, source, title, note, summary, fields, pinned, created_by, message_count, created_at, updated_at')
        .gte('updated_at', range.fromIso).lte('updated_at', range.toIso);
      if (fc !== null) query = query.eq('om_account_id', fc);
      if (src !== 'all') query = query.eq('source', src);
      if (q) query = query.ilike('note', `%${q.replace(/[%_\\]/g, m => `\\${m}`)}%`);
      return query.order('updated_at', { ascending: false }).range(a, b);
    }),
  ]);
  const creatorOf = new Map(creators.map(c => [c.om_account_id, c]));
  const key = (r: NoteRow) => `${r.om_account_id}:${r.fan_id}`;
  const fans = new Set(rows.map(key));
  // „Neueste je Fan“: je Fan die neueste KI-Zusammenfassung und die neueste OM-Notiz.
  const seen = new Set<string>();
  const shown = view === 'all' ? rows : rows.filter(r => { const k = `${key(r)}:${r.source}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const list = shown.slice(0, 300);
  const names = await loadFanNames(db, list);
  refreshShownNames(list, names);
  const aiOn = !!process.env.ANTHROPIC_API_KEY;
  const baseParams = { ...rangeQuery(range), fc: params.fc, src: params.src, view: params.view, q: q || undefined };
  const num = (v: number) => fmtNum(t.lang, v);

  return <>
    <div className="page-head">
      <div>
        <h1>{N.title}</h1>
        <p className="muted small">{N.intro}</p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/notes" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={dayKey(now)} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>
    {!aiOn && <p className="notice small">{N.notConfigured}</p>}
    <div className="filters">
      <FilterLinks base="/notes" param="fc" current={params.fc ?? ''} params={baseParams}
        options={[{ value: '', label: t.common.allCreators }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
      <FilterLinks base="/notes" param="src" current={src === 'all' ? '' : src} params={baseParams}
        options={[{ value: '', label: N.source.all }, { value: 'manual', label: N.source.manual }, { value: 'ai', label: N.source.ai }, { value: 'om', label: N.source.om }]} />
      <FilterLinks base="/notes" param="view" current={view === 'latest' ? '' : view} params={baseParams}
        options={[{ value: '', label: N.view.latest }, { value: 'all', label: N.view.all }]} />
      <form action="/notes" method="get" className="note-search" role="search">
        {Object.entries(baseParams).filter(([k, v]) => k !== 'q' && v).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <input type="search" name="q" defaultValue={q} placeholder={N.search} aria-label={N.search} />
        <button type="submit" className="link-btn small">{N.searchBtn}</button>
      </form>
    </div>

    <section className="kpis">
      <div className="kpi"><span>{N.kpis.notes}</span><strong>{num(rows.length)}</strong></div>
      <div className="kpi"><span>{N.kpis.ai}</span><strong>{num(rows.filter(r => r.source === 'ai').length)}</strong></div>
      <div className="kpi"><span>{N.kpis.om}</span><strong>{num(rows.filter(r => r.source === 'om').length)}</strong></div>
      <div className="kpi"><span>{N.kpis.fans}</span><strong>{num(fans.size)}</strong></div>
    </section>

    <section className="card">
      <div className="table-wrap"><table>
        <thead><tr><th>{N.cols.fan}</th><th>{N.cols.creator}</th><th>{N.cols.source}</th><th>{N.cols.note}</th><th>{N.cols.at}</th><th>{N.cols.by}</th></tr></thead>
        <tbody>{list.length === 0 ? <tr><td colSpan={6} className="muted">{N.none}</td></tr> : list.map(r => <tr key={r.id}>
          <td><FanCell fanId={r.fan_id} fan={names.get(key(r))} creator={creatorOf.get(r.om_account_id)} lang={t.lang} />
            {aiOn && <div className="notes"><AiSummaryButton account={r.om_account_id} fan={r.fan_id} lang={t.lang} again /></div>}</td>
          <td>{creatorLabel(creatorOf.get(r.om_account_id))}</td>
          <td><span className={`pill src-${r.source}`}>{N.source[r.source]}</span>
            {r.pinned && <div><span className="pill small">{t.notes.pinned}</span></div>}</td>
          <td className="note-cell">{r.source === 'ai' && Array.isArray(r.fields)
            ? <><AiFields fields={r.fields} summary={r.summary ?? ''} />{r.message_count != null && <div className="muted small">{N.messages(r.message_count)}</div>}</>
            : <>{r.title && <strong>{r.title}: </strong>}<span className="pre">{(r.source === 'om' ? noteToText(r.note) : r.note) || '—'}</span></>}</td>
          <td><LocalTime lang={t.lang} iso={r.updated_at} withDate /></td>
          <td className="muted small">{r.source === 'om' ? 'OnlyMonsters' : (r.created_by ?? '—')}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
    <p className="muted small">{N.footnote}</p>
  </>;
}
