import Link from 'next/link';
import { requirePage } from '@/components/app-shell';
import { DateRangePicker } from '@/components/date-range';
import { RefreshButton } from '@/components/refresh-button';
import { RosterForm } from '@/components/roster-form';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, dayKey, isSale, isTip, requestTime, selectAll } from '@/lib/data';
import { resolveRange, rangeQuery } from '@/lib/range';
import { getT } from '@/lib/i18n-server';
import { workDict } from '@/lib/i18n-work';
import { fmtMoney, fmtNum, fmtWeekday } from '@/lib/i18n';
import { loadTargets } from '@/lib/settings-data';
import { loadAllAccounts, loadRoster } from '@/lib/roster';
import { unassignedAccounts } from '@/lib/creators';
import { addDays, mondayOf, planDueDay } from '@/lib/mass-plan';

export const dynamic = 'force-dynamic';

// Creator-Tab (Tan 15.12.): je Creator eine Seite mit den Fans von High- bis Low-Spender und ihren Notizen.
export default async function Creators({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [member, t, params] = await Promise.all([requirePage('creators'), getT(), searchParams]);
  const C = workDict(t.lang).creators;
  const isAdmin = member.role === 'admin';
  const now = requestTime();
  const range = resolveRange(params, now, APP_TZ, '30d');
  const db = await createClient();
  const [roster, accounts, targets] = await Promise.all([loadRoster(db, { all: true }), loadAllAccounts(db), loadTargets(db)]);
  const active = roster.filter(c => c.active);
  const ids = [...new Set(active.flatMap(c => c.om_account_ids))];
  const base = () => db.from('bt_fan_summary').select('fan_id', { count: 'exact', head: true });
  const count = (acc: number[], build: (q: ReturnType<typeof base>) => ReturnType<typeof base>) => acc.length
    ? Promise.resolve(build(base().in('om_account_id', acc))).then(r => (typeof r.count === 'number' ? r.count : null))
    : Promise.resolve(null);
  const [txs, notes, counts] = await Promise.all([
    ids.length ? selectAll<{ om_account_id: number; amount: number; type: string | null }>((a, b) => db.from('bt_transactions').select('om_account_id, amount, type')
      .in('om_account_id', ids).gte('occurred_at', range.fromIso).lte('occurred_at', range.toIso).range(a, b)) : Promise.resolve([]),
    ids.length ? selectAll<{ om_account_id: number; fan_id: string }>((a, b) => db.from('bt_fan_notes').select('om_account_id, fan_id')
      .in('om_account_id', ids).gte('updated_at', range.fromIso).lte('updated_at', range.toIso).range(a, b)) : Promise.resolve([]),
    Promise.all(active.map(c => Promise.all([
      count(c.om_account_ids, q => q.gte('spent', targets.whale_min_spend)),
      count(c.om_account_ids, q => q.gte('spent', targets.big_spender_min).lt('spent', targets.whale_min_spend)),
      count(c.om_account_ids, q => q.gt('spent', 0).lt('spent', targets.big_spender_min)),
    ]))),
  ]);
  const revenueOf = new Map<number, number>();
  for (const x of txs) if (isSale(x.type) || isTip(x.type)) revenueOf.set(x.om_account_id, (revenueOf.get(x.om_account_id) ?? 0) + Number(x.amount));
  const accountName = new Map(accounts.map(a => [a.om_account_id, a.username ? `@${a.username}` : a.name ?? String(a.om_account_id)]));
  const free = unassignedAccounts(accounts, roster);
  const money = (v: number | null) => fmtMoney(t.lang, v);
  const num = (v: number | null) => (v == null ? '—' : fmtNum(t.lang, v));
  const today = dayKey(now);
  const nextMonday = addDays(mondayOf(today), 7);
  const baseParams = rangeQuery(range);

  return <>
    <div className="page-head">
      <div>
        <h1>{C.title}</h1>
        <p className="muted small">{C.intro}</p>
      </div>
      <div className="head-actions">
        <DateRangePicker base="/creators" params={baseParams} range={range.key} fromDay={range.fromDay} toDay={range.toDay} today={today} lang={t.lang} />
        <RefreshButton lang={t.lang} />
      </div>
    </div>
    {isAdmin && free.length > 0 && <p className="notice small">{C.unassigned(free.map(a => a.username ? `@${a.username}` : a.name).join(', '))}</p>}

    <section className="creator-grid">
      {active.map((c, i) => {
        const [whales, bigs, buyers] = counts[i];
        const revenue = c.om_account_ids.length ? c.om_account_ids.reduce((s, a) => s + (revenueOf.get(a) ?? 0), 0) : null;
        const own = new Set(c.om_account_ids);
        const cNotes = notes.filter(n => own.has(n.om_account_id));
        const range0 = range.key === 'all' ? '' : `?${new URLSearchParams(baseParams as Record<string, string>).toString()}`;
        return <Link key={c.slug} href={`/creators/${c.slug}${range0}`} className="card creator-card" data-creator={c.slug}>
          <div className="creator-head">
            <h2>{c.name}{c.alias && <span className="muted"> · {c.alias}</span>}</h2>
            {c.niche && <p className="muted small">{c.niche}</p>}
            <p className="muted small">{c.om_account_ids.length ? c.om_account_ids.map(a => accountName.get(a) ?? a).join(' · ') : C.noAccount}</p>
          </div>
          <dl className="mini-kpis">
            <div><dt>{C.kpis.revenue}</dt><dd>{money(revenue)}</dd></div>
            <div><dt>{C.kpis.notes}</dt><dd>{c.om_account_ids.length ? num(cNotes.length) : '—'}</dd></div>
            <div><dt>{C.kpis.whales}</dt><dd>{num(whales)}</dd></div>
            <div><dt>{C.kpis.bigs}</dt><dd>{num(bigs)}</dd></div>
            <div><dt>{C.kpis.buyers}</dt><dd>{num(buyers)}</dd></div>
            <div><dt>{C.kpis.fansWithNotes}</dt><dd>{c.om_account_ids.length ? num(new Set(cNotes.map(n => `${n.om_account_id}:${n.fan_id}`)).size) : '—'}</dd></div>
          </dl>
          <p className="muted small">{C.lang[c.mm_language]} · {C.planDue(fmtWeekday(t.lang, planDueDay(nextMonday, c.plan_due_dow)))}{c.team ? ` · ${c.team}` : ''}</p>
        </Link>;
      })}
      {active.length === 0 && <p className="muted">{workDict(t.lang).plan.noCreators}</p>}
    </section>

    {isAdmin && <section className="card">
      <details>
        <summary><strong>{C.form.add}</strong></summary>
        <RosterForm creator={null} accounts={accounts.map(a => ({ ...a, owner: roster.find(c => c.om_account_ids.includes(a.om_account_id))?.name ?? null }))} lang={t.lang} />
      </details>
      {roster.some(c => !c.active) && <p className="muted small">{C.inactive}: {roster.filter(c => !c.active).map((c, i) => <span key={c.slug}>{i ? ', ' : ''}<Link href={`/creators/${c.slug}`}>{c.name}</Link></span>)}</p>}
    </section>}
    <p className="muted small">{C.fans.footnote}</p>
  </>;
}
