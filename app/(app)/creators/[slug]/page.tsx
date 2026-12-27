import Link from 'next/link';
import { refreshShownNames } from '@/lib/fan-names';
import { notFound } from 'next/navigation';
import { requirePage } from '@/components/app-shell';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { FilterLinks } from '@/components/filters';
import { FanCell } from '@/components/fan-cell';
import { FanNotes, AiFields } from '@/components/fan-notes';
import { AddFanNote, DeleteFanNote } from '@/components/creator-notes';
import { RosterForm } from '@/components/roster-form';
import { Age } from '@/components/local-time';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, dayKey, isSale, isTip, loadCreators, requestTime, type Creator } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { workDict } from '@/lib/i18n-work';
import { insightsDict } from '@/lib/i18n-insights';
import { fmtMoney, fmtNum, fmtWeekday } from '@/lib/i18n';
import { isActiveSub, segmentOf, type FanSummary, type Segment } from '@/lib/insights';
import { loadFanNames, loadTargets } from '@/lib/settings-data';
import { loadAllAccounts, loadRoster } from '@/lib/roster';
import { noteToText } from '@/lib/targets';
import { addDays, mondayOf, planDueDay } from '@/lib/mass-plan';

// Zeit für das Nachladen der Fan-Namen im Hintergrund (nach der Antwort).
export const maxDuration = 90;

export const dynamic = 'force-dynamic';

const COLS = 'om_account_id, fan_id, total, sales, tips, sales_count, last_tx_at, last_sale_at, first_purchase_at, first_sub_at, last_sub_at, expires_at, last_sub_type, last_sub_price, spent';
const SEGS = ['all', 'whale', 'big', 'buyer', 'nonbuyer'] as const;
type Seg = (typeof SEGS)[number];
const NOTE_FILTERS = ['all', 'with', 'without'] as const;
type NoteFilter = (typeof NOTE_FILTERS)[number];
const PAGE = 100;
const key = (x: { om_account_id: number; fan_id: string }) => `${x.om_account_id}:${x.fan_id}`;

type NoteRow = {
  id: string; om_account_id: number; fan_id: string; source: 'om' | 'ai' | 'manual'; title: string | null; note: string; summary: string | null;
  fields: { label: string; value: string }[] | null; pinned: boolean; created_by: string | null; updated_at: string;
};

// Eine Creatorin: Fans von High- zu Low-Spender, je Fan alle Notizen (Team, KI, OnlyMonsters) und „Notiz hinzufügen“.
export default async function CreatorPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [member, t, { slug }, sp] = await Promise.all([requirePage('creators'), getT(), params, searchParams]);
  const C = workDict(t.lang).creators;
  const F = C.fans;
  const SEGT = insightsDict(t.lang).fans;
  const isAdmin = member.role === 'admin';
  const now = requestTime();
  const range = resolveRange(sp, now, APP_TZ, '30d');
  const db = await createClient();
  const [roster, creators, targets, accounts] = await Promise.all([loadRoster(db, { all: true }), loadCreators(db), loadTargets(db), loadAllAccounts(db)]);
  const creator = roster.find(c => c.slug === slug);
  if (!creator) notFound();

  const seg: Seg = (SEGS as readonly string[]).includes(sp.seg ?? '') ? sp.seg as Seg : 'all';
  const nf: NoteFilter = (NOTE_FILTERS as readonly string[]).includes(sp.notes ?? '') ? sp.notes as NoteFilter : 'all';
  const accAll = creator.om_account_ids;
  const acc = sp.acc && accAll.includes(Number(sp.acc)) ? [Number(sp.acc)] : accAll;
  const q = (sp.q ?? '').trim().slice(0, 60);
  const limit = Math.min(500, Math.max(PAGE, Number(sp.n) || PAGE));

  // Alle Notizen dieser Accounts: Schlüssel der Fans mit Notizen (für Filter) und Notizen der gezeigten Fans.
  const noteKeysP = acc.length ? Promise.all(acc.map(a => db.from('bt_fan_notes').select('om_account_id, fan_id').eq('om_account_id', a).limit(10000)))
    .then(rs => new Set(rs.flatMap(r => (r.data ?? []) as { om_account_id: number; fan_id: string }[]).map(key))) : Promise.resolve(new Set<string>());

  // Suche nach Name: bt_fans (username / custom_name), dann deren Ausgaben.
  const searchKeysP = q && acc.length ? Promise.all(acc.flatMap(a => (['username', 'custom_name'] as const).map(col =>
    db.from('bt_fans').select('om_account_id, fan_id').eq('om_account_id', a).ilike(col, `%${q.replace(/[%_\\]/g, m => `\\${m}`)}%`).limit(200))))
    .then(rs => new Set(rs.flatMap(r => (r.data ?? []) as { om_account_id: number; fan_id: string }[]).map(key))) : Promise.resolve(null);

  const [noteKeys, searchKeys] = await Promise.all([noteKeysP, searchKeysP]);

  const summaryFor = async (keys: string[]) => {
    const out: FanSummary[] = [];
    await Promise.all(acc.map(async a => {
      const ids = keys.filter(k => k.startsWith(`${a}:`)).map(k => k.split(':')[1]);
      for (let i = 0; i < ids.length; i += 150) {
        const part = ids.slice(i, i + 150);
        const { data, error } = await db.from('bt_fan_summary').select(COLS).eq('om_account_id', a).in('fan_id', part);
        if (error) throw new Error(error.message);
        const got = new Set((data ?? []).map(d => String(d.fan_id)));
        out.push(...((data ?? []) as FanSummary[]), ...part.filter(id => !got.has(id)).map(id => ({ om_account_id: a, fan_id: id, total: 0, sales: 0, tips: 0, sales_count: 0, last_tx_at: null, last_sale_at: null, first_purchase_at: null, first_sub_at: null, last_sub_at: null, expires_at: null, last_sub_type: null, last_sub_price: null })));
      }
    }));
    return out;
  };

  let fans: FanSummary[] = [];
  if (acc.length) {
    if (searchKeys) fans = await summaryFor([...searchKeys]);
    else if (nf === 'with') fans = await summaryFor([...noteKeys]);
    else {
      const qb = () => db.from('bt_fan_summary').select(COLS).in('om_account_id', acc);
      const res = seg === 'nonbuyer' ? await qb().eq('spent', 0).order('last_sub_at', { ascending: false, nullsFirst: false }).limit(1000)
        : seg === 'whale' ? await qb().gte('spent', targets.whale_min_spend).order('spent', { ascending: false }).limit(1000)
        : seg === 'big' ? await qb().gte('spent', targets.big_spender_min).lt('spent', targets.whale_min_spend).order('spent', { ascending: false }).limit(1000)
        : seg === 'buyer' ? await qb().gt('spent', 0).lt('spent', targets.big_spender_min).order('spent', { ascending: false }).limit(1000)
        : await qb().gt('spent', 0).order('spent', { ascending: false }).limit(1000);
      if (res.error) throw new Error(res.error.message);
      fans = (res.data ?? []) as FanSummary[];
    }
  }
  const spentOf = (f: FanSummary) => (Number(f.sales) || 0) + (Number(f.tips) || 0);
  const rows = fans.map(f => ({ f, k: key(f), segment: segmentOf(f, targets), spent: spentOf(f) }))
    .filter(r => {
      if (seg !== 'all' && (seg === 'nonbuyer' ? r.spent > 0 : r.segment !== seg)) return false;
      if (seg === 'all' && !searchKeys && nf !== 'with' && r.spent <= 0) return false;
      if (nf === 'with' && !noteKeys.has(r.k)) return false;
      if (nf === 'without' && noteKeys.has(r.k)) return false;
      return true;
    })
    .sort((a, b) => b.spent - a.spent || Date.parse(b.f.last_sub_at ?? '1970-01-01') - Date.parse(a.f.last_sub_at ?? '1970-01-01'));
  const shown = rows.slice(0, limit);

  // Für die gezeigten Fans: Notizen, Namen, Ausgaben im Zeitraum.
  const notesOf = new Map<string, NoteRow[]>();
  const inRange = new Map<string, number>();
  const byAcc = new Map<number, string[]>();
  for (const r of shown) (byAcc.get(r.f.om_account_id) ?? byAcc.set(r.f.om_account_id, []).get(r.f.om_account_id)!).push(r.f.fan_id);
  const [names] = await Promise.all([
    loadFanNames(db, shown.map(r => r.f)),
    Promise.all([...byAcc.entries()].flatMap(([a, ids]) => {
      const jobs: Promise<void>[] = [];
      for (let i = 0; i < ids.length; i += 150) {
        const part = ids.slice(i, i + 150);
        jobs.push(Promise.resolve(db.from('bt_fan_notes').select('id, om_account_id, fan_id, source, title, note, summary, fields, pinned, created_by, updated_at')
          .eq('om_account_id', a).in('fan_id', part).order('updated_at', { ascending: false }).limit(2000)).then(({ data }) => {
          for (const n of (data ?? []) as NoteRow[]) (notesOf.get(key(n)) ?? notesOf.set(key(n), []).get(key(n))!).push(n);
        }));
        jobs.push(Promise.resolve(db.from('bt_transactions').select('om_account_id, fan_id, amount, type').eq('om_account_id', a).in('fan_id', part)
          .gte('occurred_at', range.fromIso).lte('occurred_at', range.toIso).limit(5000)).then(({ data }) => {
          for (const x of (data ?? []) as { om_account_id: number; fan_id: string; amount: number; type: string | null }[]) {
            if (isSale(x.type) || isTip(x.type)) inRange.set(key(x), (inRange.get(key(x)) ?? 0) + Number(x.amount));
          }
        }));
      }
      return jobs;
    })),
  ]);
  refreshShownNames(shown.map(r => r.f), names);
  // Angeheftete zuerst, dann neueste.
  for (const list of notesOf.values()) list.sort((a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(b.updated_at) - Date.parse(a.updated_at));

  const creatorOf = new Map<number, Creator>(creators.map(c => [c.om_account_id, c]));
  // Inaktive Creator fehlen in loadCreators; für Chat-Links trotzdem die Account-Daten nehmen.
  const accountName = new Map(accounts.map(a => [a.om_account_id, a.username ? `@${a.username}` : a.name ?? String(a.om_account_id)]));
  const money = (v: number | null | undefined) => fmtMoney(t.lang, v);
  const hints = SEGT.segHints(targets.whale_min_spend, targets.big_spender_min);
  const today = dayKey(now);
  const nextMonday = addDays(mondayOf(today), 7);
  const baseParams = { ...rangeQuery(range), seg: seg === 'all' ? undefined : seg, notes: nf === 'all' ? undefined : nf, acc: sp.acc, q: q || undefined };
  const base = `/creators/${creator.slug}`;
  const aiOn = !!process.env.ANTHROPIC_API_KEY;

  return <>
    <div className="page-head">
      <div>
        <p className="muted small"><Link href="/creators">{C.title}</Link> /</p>
        <h1>{creator.name}{creator.alias && <span className="muted"> · {creator.alias}</span>}</h1>
        <p className="muted small">
          {accAll.length ? accAll.map(a => accountName.get(a) ?? a).join(' · ') : C.noAccount}
          {creator.niche && ` · ${creator.niche}`} · {C.lang[creator.mm_language]} · {C.planDue(fmtWeekday(t.lang, planDueDay(nextMonday, creator.plan_due_dow)))}
          {' · '}<Link href={`/mass-plan?c=${creator.slug}`}>{workDict(t.lang).plan.title} →</Link>
        </p>
      </div>
      <div className="head-actions">
        <DateRangePicker base={base} params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={today} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>
    {!creator.active && <p className="notice small">{C.inactiveBanner}</p>}

    <section className="card">
      <div className="fan-steps">
        <div className="fan-step" data-step="spender">
          <span className="step-label">{F.steps.spender}</span>
          <FilterLinks base={base} param="seg" current={seg === 'all' ? '' : seg} params={{ ...baseParams, n: undefined }}
            options={SEGS.map(s => ({ value: s === 'all' ? '' : s, label: F.seg[s] }))} />
          {seg !== 'all' && seg !== 'nonbuyer' && <span className="muted small">{hints[seg as Segment]}</span>}
        </div>
        <div className="fan-step" data-step="notes">
          <span className="step-label">{F.steps.notes}</span>
          <FilterLinks base={base} param="notes" current={nf === 'all' ? '' : nf} params={{ ...baseParams, n: undefined }}
            options={NOTE_FILTERS.map(s => ({ value: s === 'all' ? '' : s, label: s === 'with' ? `${F.notesFilter[s]} · ${fmtNum(t.lang, noteKeys.size)}` : F.notesFilter[s] }))} />
        </div>
        {accAll.length > 1 && <div className="fan-step" data-step="account">
          <span className="step-label">{F.steps.account}</span>
          <FilterLinks base={base} param="acc" current={sp.acc && acc.length === 1 ? String(acc[0]) : ''} params={{ ...baseParams, n: undefined }}
            options={[{ value: '', label: F.allAccounts }, ...accAll.map(a => ({ value: String(a), label: accountName.get(a) ?? String(a) }))]} />
        </div>}
        <form action={base} method="get" className="note-search" role="search">
          {Object.entries(baseParams).filter(([k, v]) => k !== 'q' && v).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <input type="search" name="q" defaultValue={q} placeholder={F.search} aria-label={F.search} />
          <button type="submit" className="link-btn small">{F.searchBtn}</button>
        </form>
      </div>

      <div className="table-wrap"><table className="creator-fans">
        <thead><tr>
          <th>{F.cols.n}</th><th>{F.cols.fan}</th><th>{F.cols.spender}</th><th className="num">{F.cols.spent}</th><th className="num">{F.cols.inRange}</th>
          <th>{F.cols.lastBuy}</th><th>{F.cols.sub}</th><th>{F.cols.notes}</th>
        </tr></thead>
        <tbody>{shown.length === 0 ? <tr><td colSpan={8} className="muted">{accAll.length ? F.none : C.noAccount}</td></tr> : shown.map((r, i) => {
          const notes = notesOf.get(r.k) ?? [];
          const sub = r.f.expires_at ? isActiveSub(r.f, now) : null;
          const cr = creatorOf.get(r.f.om_account_id);
          return <tr key={r.k} data-segment={r.segment} data-notes={notes.length}>
            <td className="muted">{i + 1}</td>
            <td><FanCell fanId={r.f.fan_id} fan={names.get(r.k)} creator={cr} lang={t.lang} />
              {accAll.length > 1 && <div className="muted small">{accountName.get(r.f.om_account_id)}</div>}</td>
            <td><span className={`pill seg-${r.segment}`} title={hints[r.segment]}>{SEGT.segments[r.segment]}</span></td>
            <td className="num"><strong>{money(r.spent)}</strong></td>
            <td className="num">{inRange.has(r.k) ? money(inRange.get(r.k)!) : '—'}</td>
            <td>{r.f.last_sale_at || r.f.last_tx_at ? <Age iso={(r.f.last_sale_at ?? r.f.last_tx_at)!} now={now} lang={t.lang} /> : <span className="muted">{F.never}</span>}</td>
            <td>{sub === null ? <span className="muted">—</span> : <span className={sub ? 'ok-text small' : 'danger-text small'}>{sub ? F.subActive : F.subEnded}</span>}</td>
            <td className="note-cell">
              <details className="fan-notes-box">
                <summary>{notes.length ? C.notes.count(notes.length) : C.notes.none}{notes[0] && <span className="muted small note-peek"> · {(notes[0].summary || noteToText(notes[0].note)).slice(0, 90)}</span>}</summary>
                <ul className="note-list">{notes.map(n => <li key={n.id} data-source={n.source}>
                  <span className={`pill small src-${n.source}`}>{C.notes.source[n.source]}</span>{n.pinned && <span className="pill small">📌</span>}{' '}
                  {n.source === 'ai' && Array.isArray(n.fields) ? <AiFields fields={n.fields} summary={n.summary ?? ''} />
                    : <>{n.title && <strong>{n.title}: </strong>}<span className="pre">{noteToText(n.note)}</span></>}
                  <div className="muted small"><Age iso={n.updated_at} now={now} lang={t.lang} />{n.created_by && n.source !== 'om' && ` · ${C.notes.by(n.created_by)}`}
                    {n.source === 'manual' && (isAdmin || n.created_by === member.email) && <> · <DeleteFanNote id={n.id} lang={t.lang} /></>}</div>
                </li>)}</ul>
                <AddFanNote account={r.f.om_account_id} fan={r.f.fan_id} lang={t.lang} />
                <FanNotes account={r.f.om_account_id} fan={r.f.fan_id} lang={t.lang} ai={aiOn} />
              </details>
            </td>
          </tr>;
        })}</tbody>
      </table></div>
      {rows.length > shown.length && <p className="muted small">{F.more(shown.length, rows.length)} <Link href={`${base}?${new URLSearchParams(Object.entries({ ...baseParams, n: String(limit + PAGE) }).filter(([, v]) => v) as [string, string][]).toString()}`}>{F.showMore}</Link></p>}
      <p className="muted small">{F.footnote}</p>
    </section>

    {isAdmin && <section className="card">
      <details>
        <summary><strong>{C.form.edit}</strong></summary>
        <RosterForm creator={creator} accounts={accounts.map(a => ({ ...a, owner: roster.find(c => c.om_account_ids.includes(a.om_account_id))?.name ?? null }))} lang={t.lang} />
      </details>
    </section>}
  </>;
}
