import Link from 'next/link';
import { requirePage } from '@/components/app-shell';
import { RefreshButton } from '@/components/refresh-button';
import { FilterLinks } from '@/components/filters';
import { NavLink } from '@/components/nav-pending';
import { LocalTime } from '@/components/local-time';
import { CopyPrevWeek, ImportBox, SlotCell, WeekActions, type SentOption, type SlotView } from '@/components/mass-plan';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, dayKey, requestTime, selectAll } from '@/lib/data';
import { dayStartUtc } from '@/lib/time';
import { getT } from '@/lib/i18n-server';
import { workDict } from '@/lib/i18n-work';
import { fmtDate, fmtMoney, fmtNum, fmtShortDay, fmtWeekday } from '@/lib/i18n';
import { hrefWith } from '@/lib/url';
import { loadRoster } from '@/lib/roster';
import {
  addDays, isDay, matchSent, mondayOf, MM_PER_DAY, planDueDay, WEEK_STATUSES, weekDays, weekTotals,
  type SentMass, type Slot, type WeekStatus,
} from '@/lib/mass-plan';

export const dynamic = 'force-dynamic';

type WeekRow = { creator_slug: string; week_start: string; status: WeekStatus; comment: string | null; submitted_by: string | null; submitted_at: string | null; reviewed_by: string | null; reviewed_at: string | null };
const SLOT_COLS = 'id, creator_slug, day, slot, kind, text, instruction, duration, time_of_day, price, status, om_account_id, om_mass_id';
const MASS_COLS = 'om_account_id, kind, id, text, created_at, price_gross, sent, viewed, replied, purchased, purchased_gross';

// Mass-Message-Plan (Tan 15.12.): ersetzt das Google Sheet. 3 MMs pro Creator und Tag, Freigabe durch Tan, Tracking aus OnlyMonsters.
export default async function MassPlan({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [member, t, params] = await Promise.all([requirePage('massplan'), getT(), searchParams]);
  const P = workDict(t.lang).plan;
  const isAdmin = member.role === 'admin';
  const now = requestTime();
  const today = dayKey(now);
  const thisMonday = mondayOf(today);
  const monday = isDay(params.w) ? mondayOf(params.w) : thisMonday;
  const days = weekDays(monday);
  const sunday = days[6];
  const db = await createClient();
  const roster = await loadRoster(db);
  const creator = roster.find(c => c.slug === params.c) ?? null;
  const shownCreators = creator ? [creator] : roster;
  const accountsOf = (slug: string) => roster.find(c => c.slug === slug)?.om_account_ids ?? [];
  const ids = [...new Set(shownCreators.flatMap(c => c.om_account_ids))];
  const fromIso = dayStartUtc(monday, APP_TZ).toISOString();
  const toIso = new Date(dayStartUtc(addDays(sunday, 1), APP_TZ).getTime() - 1).toISOString();

  const [slotRes, weekRes, sent] = await Promise.all([
    (() => { let q = db.from('bt_mm_plan').select(SLOT_COLS).gte('day', monday).lte('day', sunday); if (creator) q = q.eq('creator_slug', creator.slug); return q.order('day').order('slot').limit(2000); })(),
    (() => { let q = db.from('bt_mm_week').select('creator_slug, week_start, status, comment, submitted_by, submitted_at, reviewed_by, reviewed_at').eq('week_start', monday); if (creator) q = q.eq('creator_slug', creator.slug); return q; })(),
    ids.length ? selectAll<SentMass>(() => db.from('bt_mass_messages').select(MASS_COLS).in('om_account_id', ids)
      .gte('created_at', fromIso).lte('created_at', toIso).order('created_at'), ['om_account_id', 'kind', 'id']) : Promise.resolve([] as SentMass[]),
  ]);
  const slots = ((slotRes.data ?? []) as (Slot & { id: string })[]).map(s => ({ ...s, day: String(s.day).slice(0, 10), price: s.price == null ? null : Number(s.price), om_account_id: s.om_account_id == null ? null : Number(s.om_account_id) }));
  const weeks = new Map(((weekRes.data ?? []) as WeekRow[]).map(w => [w.creator_slug, w]));
  const dayOf = (iso: string) => dayKey(iso);
  const matches = matchSent(slots, sent, accountsOf, dayOf);

  const money = (v: number | null | undefined) => fmtMoney(t.lang, v);
  const num = (v: number | null | undefined) => fmtNum(t.lang, v);
  const rate = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10} %` : '—');
  const statusOf = (slug: string): WeekStatus => {
    const s = weeks.get(slug)?.status;
    return s && (WEEK_STATUSES as readonly string[]).includes(s) ? s : 'draft';
  };
  const dueOf = (slug: string) => planDueDay(monday, roster.find(c => c.slug === slug)?.plan_due_dow ?? 0);
  const overdue = (slug: string) => statusOf(slug) !== 'approved' && statusOf(slug) !== 'submitted' && today > dueOf(slug) && today <= sunday;
  const weekParams = { c: creator?.slug, w: monday === thisMonday ? undefined : monday };
  const href = (patch: Record<string, string | undefined>) => hrefWith('/mass-plan', weekParams, patch);
  const span = `${fmtShortDay(t.lang, monday)} – ${fmtDate(t.lang, sunday)}`;

  const header = <div className="page-head">
    <div>
      <h1>{P.title}</h1>
      <p className="muted small">{P.intro}</p>
    </div>
    <div className="head-actions">
      <div className="week-nav" aria-label={P.week}>
        <div className="segmented">
          <NavLink href={href({ w: addDays(monday, -7) })}><span aria-hidden="true" title={P.prevWeek}>{P.prev}</span><span className="sr-only">{P.prevWeek}</span></NavLink>
          <NavLink href={href({ w: undefined })} current={monday === thisMonday}>{P.thisWeek}</NavLink>
          <NavLink href={href({ w: addDays(thisMonday, 7) })} current={monday === addDays(thisMonday, 7)}>{P.nextWeek}</NavLink>
          <NavLink href={href({ w: addDays(monday, 7) })}><span aria-hidden="true" title={P.nextWeekArrow}>{P.next}</span><span className="sr-only">{P.nextWeekArrow}</span></NavLink>
        </div>
        <form action="/mass-plan" method="get" className="row">
          {creator && <input type="hidden" name="c" value={creator.slug} />}
          <input type="date" name="w" defaultValue={monday} aria-label={P.goTo} />
          <button className="link-btn small">{P.goTo}</button>
        </form>
        <span className="range-span muted small">{P.week} {span}</span>
      </div>
      <RefreshButton lang={t.lang} />
    </div>
  </div>;
  const creatorBar = <div className="filters">
    <FilterLinks base="/mass-plan" param="c" current={creator?.slug ?? ''} params={weekParams}
      options={[{ value: '', label: P.allCreators }, ...roster.map(c => ({ value: c.slug, label: c.name, badge: statusOf(c.slug) === 'submitted' ? '!' : undefined }))]} />
  </div>;
  const rules = <details className="card rules">
    <summary><strong>{P.rules.title}</strong></summary>
    <ul className="small">{P.rules.items.map(r => <li key={r}>{r}</li>)}</ul>
  </details>;

  if (!roster.length) return <>{header}<p className="notice">{P.noCreators}</p></>;

  // Übersicht: alle Creator dieser Woche.
  if (!creator) {
    return <>
      {header}
      {creatorBar}
      <section className="card">
        <h2>{P.overviewTitle}</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>{P.cols.creator}</th><th>{P.cols.status}</th><th>{P.cols.due}</th><th className="num">{P.cols.planned}</th><th className="num">{P.cols.ready}</th>
            <th className="num">{P.cols.sent}</th><th className="num">{P.cols.viewRate}</th><th className="num">{P.cols.bought}</th><th className="num">{P.cols.revenue}</th></tr></thead>
          <tbody>{roster.map(c => {
            const tot = weekTotals(slots.filter(s => s.creator_slug === c.slug), matches);
            const st = statusOf(c.slug);
            const hasAcc = c.om_account_ids.length > 0;
            return <tr key={c.slug} data-creator={c.slug}>
              <td><Link href={href({ c: c.slug })}><strong>{c.name}</strong></Link>{c.alias && <span className="muted small"> · {c.alias}</span>}</td>
              <td><span className={`pill wk-${st}`}>{P.weekStatus[st]}</span></td>
              <td>{fmtWeekday(t.lang, dueOf(c.slug))}{overdue(c.slug) && <div className="small danger-text">{P.overdue}</div>}</td>
              <td className="num"><span className={tot.planned < tot.target ? 'warn-text' : 'ok-text'}>{tot.planned}/{tot.target}</span></td>
              <td className="num">{num(tot.ready)}</td>
              <td className="num">{num(tot.sent)}</td>
              <td className="num">{hasAcc ? rate(tot.viewed, tot.viewBase) : '—'}</td>
              <td className="num">{hasAcc ? num(tot.bought) : '—'}</td>
              <td className="num">{hasAcc ? <strong>{money(tot.revenue)}</strong> : '—'}</td>
            </tr>;
          })}</tbody>
        </table></div>
      </section>
      {rules}
      <p className="muted small">{P.footnote}</p>
    </>;
  }

  // Wochenplan einer Creatorin.
  const mine = slots.filter(s => s.creator_slug === creator.slug);
  const tot = weekTotals(mine, matches);
  const st = statusOf(creator.slug);
  const week = weeks.get(creator.slug);
  const own = new Set(creator.om_account_ids);
  const mySent = sent.filter(m => own.has(m.om_account_id));
  const usedKeys = new Set([...matches.values()].map(x => `${x.mass.om_account_id}:${x.mass.id}`));
  const unplanned = mySent.filter(m => !usedKeys.has(`${m.om_account_id}:${m.id}`));
  const maxSlot = Math.max(MM_PER_DAY, ...mine.map(s => s.slot));
  const slotNos = Array.from({ length: maxSlot }, (_, i) => i + 1);
  const optionsFor = (day: string): SentOption[] => mySent.filter(m => dayOf(m.created_at) === day).map(m => ({
    acc: m.om_account_id, id: m.id, label: `${new Date(m.created_at).toLocaleTimeString(t.lang === 'de' ? 'de-DE' : 'en-GB', { hour: '2-digit', minute: '2-digit', timeZone: APP_TZ })} · ${(m.text || '—').replace(/<[^>]+>/g, '').slice(0, 60)}`,
  }));
  const view = (day: string, no: number): SlotView => {
    const s = mine.find(x => x.day === day && x.slot === no);
    const m = matches.get(`${creator.slug}|${day}|${no}`);
    const stats = m ? P.stats(num(m.mass.sent), m.mass.viewed == null ? '—' : rate(Number(m.mass.viewed), Number(m.mass.sent) || 0), num(m.mass.purchased), money(Number(m.mass.purchased_gross) || 0)) : null;
    return s
      ? { id: s.id ?? null, day, slot: no, kind: s.kind, text: s.text, instruction: s.instruction, duration: s.duration, time_of_day: s.time_of_day, price: s.price, status: s.status, link: m ? { acc: m.mass.om_account_id, id: m.mass.id, auto: m.auto } : null, stats }
      : { id: null, day, slot: no, kind: 'picture', text: '', instruction: '', duration: null, time_of_day: null, price: null, status: 'planned', link: null, stats: null };
  };

  return <>
    {header}
    {creatorBar}
    {!creator.om_account_ids.length && <p className="notice small">{P.noAccount}</p>}

    <section className="card week-status" data-week-status={st}>
      <div className="row spread">
        <div>
          <span className={`pill wk-${st}`}>{P.weekStatus[st]}</span>{' '}
          <span className="muted small">{P.dueOn(fmtWeekday(t.lang, dueOf(creator.slug)))}</span>
          {overdue(creator.slug) && <span className="small danger-text"> · {P.overdue}</span>}
          {week?.reviewed_by && (st === 'approved' || st === 'changes') && <span className="muted small"> · {week.reviewed_by} · <LocalTime iso={week.reviewed_at} withDate lang={t.lang} /></span>}
          {week?.submitted_by && st === 'submitted' && <span className="muted small"> · {week.submitted_by} · <LocalTime iso={week.submitted_at} withDate lang={t.lang} /></span>}
          {week?.comment && <p className="small">{week.comment}</p>}
        </div>
        <WeekActions creator={creator.slug} monday={monday} status={st} isAdmin={isAdmin} lang={t.lang} />
      </div>
    </section>

    <section className="kpis">
      <div className="kpi"><span>{P.totals.planned}</span><strong className={tot.planned < tot.target ? 'warn-text' : undefined}>{tot.planned}/{tot.target}</strong></div>
      <div className="kpi"><span>{P.totals.ready}</span><strong>{num(tot.ready)}</strong></div>
      <div className="kpi"><span>{P.totals.sent}</span><strong>{num(tot.sent)}</strong><small>{num(tot.delivered)} ×</small></div>
      <div className="kpi"><span>{P.totals.viewRate}</span><strong>{rate(tot.viewed, tot.viewBase)}</strong></div>
      <div className="kpi"><span>{P.totals.bought}</span><strong>{num(tot.bought)}</strong></div>
      <div className="kpi"><span>{P.totals.revenue}</span><strong>{money(tot.revenue)}</strong></div>
    </section>

    <section className="card">
      <div className="table-wrap"><table className="mm-grid">
        <thead><tr><th>{P.week}</th>{slotNos.map(n => <th key={n}>{P.slot(n)}</th>)}</tr></thead>
        <tbody>{days.map(d => <tr key={d} data-day={d} className={d === today ? 'is-today' : undefined}>
          <th scope="row">{fmtWeekday(t.lang, d)}</th>
          {slotNos.map(n => <td key={n}><SlotCell key={`${d}-${n}-${mine.find(x => x.day === d && x.slot === n)?.id ?? 'new'}`} creator={creator.slug} slot={view(d, n)} options={optionsFor(d)} lang={t.lang} /></td>)}
        </tr>)}</tbody>
      </table></div>
      <div className="row">
        <CopyPrevWeek creator={creator.slug} monday={monday} lang={t.lang} />
      </div>
    </section>

    {unplanned.length > 0 && <section className="card">
      <h2>{P.unplanned}</h2>
      <p className="muted small">{P.unplannedHint}</p>
      <div className="table-wrap"><table>
        <tbody>{unplanned.map(m => <tr key={`${m.om_account_id}-${m.id}`}>
          <td><LocalTime iso={m.created_at} withDate lang={t.lang} /></td>
          <td className="text-cell">{(m.text || '—').replace(/<[^>]+>/g, '').slice(0, 160)}</td>
          <td className="small">{P.stats(num(m.sent), m.viewed == null ? '—' : rate(Number(m.viewed), Number(m.sent) || 0), num(m.purchased), money(Number(m.purchased_gross) || 0))}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}

    <details className="card">
      <summary><strong>{P.import.title}</strong></summary>
      <ImportBox creator={creator.slug} monday={monday} lang={t.lang} />
    </details>
    {rules}
    <p className="muted small">{P.footnote}</p>
  </>;
}
