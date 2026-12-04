import Link from 'next/link';
import { AppShell, requireMemberOrRedirect } from '@/components/app-shell';
import { FilterLinks } from '@/components/filters';
import { RefreshButton } from '@/components/refresh-button';
import { LocalTime } from '@/components/local-time';
import { LineChart } from '@/components/charts';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, creatorLabel, dayKey, lastDays, loadCreators, pct, requestTime, selectAll } from '@/lib/data';

export const dynamic = 'force-dynamic';

type Snapshot = {
  om_account_id: number; campaign_id: string; status: string | null; campaign_created_at: string | null; taken_at: string;
  targeted: number | null; sent: number | null; replied: number | null;
};
type Sub = { om_account_id: number; fan_id: string; subscribed_at: string; action: string | null };
type Welcome = { om_account_id: number; fan_id: string; status: string; subscribed_at: string; welcome_sent_at: string | null };

const RANGES = [{ value: '7', label: '7 Tage' }, { value: '14', label: '14 Tage' }, { value: '30', label: '30 Tage' }];
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
const num = (v: number | null | undefined) => v == null ? '—' : new Intl.NumberFormat('de-DE').format(v);

export default async function WelcomeTracking({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const member = await requireMemberOrRedirect();
  const params = await searchParams;
  const range = RANGES.some(r => r.value === params.range) ? Number(params.range) : 14;
  const creatorFilter = params.creator ? Number(params.creator) : null;
  const now = requestTime();
  const days = lastDays(range);
  const since = new Date(now - (range + 2) * 86400_000).toISOString();

  const db = await createClient();
  const [creators, snapshots, subs, welcome] = await Promise.all([
    loadCreators(db),
    selectAll<Snapshot>((a, b) => db.from('bt_auto_message_snapshots')
      .select('om_account_id, campaign_id, status, campaign_created_at, taken_at, targeted, sent, replied')
      .gte('taken_at', since).order('taken_at').range(a, b)),
    selectAll<Sub>((a, b) => db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at, action')
      .gte('subscribed_at', since).eq('action', 'subscribe').order('subscribed_at').range(a, b)),
    selectAll<Welcome>((a, b) => db.from('bt_welcome_status').select('om_account_id, fan_id, status, subscribed_at, welcome_sent_at')
      .gte('subscribed_at', since).range(a, b)),
  ]);
  const mine = <T extends { om_account_id: number }>(rows: T[]) => creatorFilter === null ? rows : rows.filter(r => r.om_account_id === creatorFilter);
  const shownCreators = creators.filter(c => creatorFilter === null || c.om_account_id === creatorFilter);

  // --- Teil 1: Zahlen von OnlyMonsters (Summen seit Kampagnenstart, pro Tag als Differenz) ---
  const snaps = mine(snapshots);
  const latestByCampaign = new Map<string, Snapshot>();
  for (const s of snaps) latestByCampaign.set(`${s.om_account_id}:${s.campaign_id}`, s);
  const current = [...latestByCampaign.values()];

  // letzter Stand je Kampagne bis Ende eines Tages (in APP_TZ)
  const lastOfDay = new Map<string, Snapshot>();
  for (const s of snaps) lastOfDay.set(`${s.om_account_id}:${s.campaign_id}:${dayKey(s.taken_at)}`, s);
  const campaignKeys = [...new Set(snaps.map(s => `${s.om_account_id}:${s.campaign_id}`))];
  const omDaily = days.map((day, i) => {
    const prevDay = i > 0 ? days[i - 1] : dayKey(new Date(Date.parse(`${day}T12:00:00Z`) - 86400_000));
    let sent = 0, replied = 0, known = false;
    for (const key of campaignKeys) {
      const end = lastOfDay.get(`${key}:${day}`);
      const start = lastOfDay.get(`${key}:${prevDay}`);
      if (!end || !start) continue;
      known = true;
      sent += Math.max(0, (end.sent ?? 0) - (start.sent ?? 0));
      replied += Math.max(0, (end.replied ?? 0) - (start.replied ?? 0));
    }
    return { day, sent: known ? sent : null, replied: known ? replied : null };
  });

  // --- Teil 2: eigene Auswertung je Abo (aus den Chats) ---
  const firstSubs = mine(subs);
  const welcomeByFan = new Map(mine(welcome).map(w => [`${w.om_account_id}:${w.fan_id}`, w]));
  const ownDaily = days.map(day => {
    const daySubs = firstSubs.filter(s => dayKey(s.subscribed_at) === day);
    const statuses = daySubs.map(s => welcomeByFan.get(`${s.om_account_id}:${s.fan_id}`)).filter(w => w && dayKey(w.subscribed_at) === day) as Welcome[];
    const count = (st: string) => statuses.filter(w => w.status === st).length;
    return {
      day, subs: daySubs.length, checked: statuses.length,
      replied: count('replied'), seen: count('seen'), unseen: count('unseen'), noMessage: count('no_message'),
    };
  });
  const totals = ownDaily.reduce((a, d) => ({ subs: a.subs + d.subs, checked: a.checked + d.checked, replied: a.replied + d.replied }), { subs: 0, checked: 0, replied: 0 });
  const rate = (part: number, whole: number) => whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

  const baseParams = { range: String(range), creator: params.creator };

  return <AppShell active="welcome" who={member.name || member.user.email || ''}>
    <div className="page-head">
      <div>
        <h1>Welcome-Message-Tracking</h1>
        <p className="muted small">Tage nach {APP_TZ}. Wie viele neue Subs antworten auf die Welcome-Message, Tag für Tag.</p>
      </div>
      <div className="head-actions">
        <FilterLinks base="/welcome" param="range" current={String(range)} params={baseParams} options={RANGES} />
        <RefreshButton />
      </div>
    </div>
    <div className="filters">
      <FilterLinks base="/welcome" param="creator" current={params.creator ?? ''} params={baseParams}
        options={[{ value: '', label: 'Alle Creator' }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
    </div>

    <section className="kpis">
      <div className="kpi"><span>Neue Subs (Erst-Abo)</span><strong>{totals.subs}</strong><small>letzte {range} Tage</small></div>
      <div className="kpi"><span>Welcome geprüft</span><strong>{totals.checked}</strong><small>Chat ausgelesen</small></div>
      <div className="kpi"><span>Geantwortet</span><strong>{totals.replied}</strong><small>{pct(totals.replied, totals.checked)} der geprüften</small></div>
      <div className="kpi"><span>Antwortquote laut OnlyMonsters</span>
        <strong>{pct(current.reduce((s, c) => s + (c.replied ?? 0), 0), current.reduce((s, c) => s + (c.sent ?? 0), 0))}</strong>
        <small>aktive Welcome-Messages, seit Start</small></div>
    </section>

    <section className="card">
      <h2>Antwortquote pro Tag</h2>
      <LineChart width={1200} height={260} labels={days.map(d => new Date(`${d}T12:00:00Z`).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }))}
        format={v => `${Math.round(v)} %`}
        series={[
          { name: 'Eigene Auswertung', color: 'var(--accent)', values: ownDaily.map(d => rate(d.replied, d.checked)) },
          { name: 'OnlyMonsters (Tagesdifferenz)', color: 'var(--teal)', values: omDaily.map(d => d.sent ? rate(d.replied ?? 0, d.sent) : 0) },
        ]} />
      <div className="legend"><span><i style={{ background: 'var(--accent)' }} />Eigene Auswertung: geantwortet ÷ geprüfte neue Subs des Tages</span>
        <span><i style={{ background: 'var(--teal)' }} />OnlyMonsters: neue Antworten ÷ neu gesendete Welcome-Messages des Tages</span></div>
    </section>

    <section className="card">
      <h2>Pro Tag</h2>
      <div className="table-wrap"><table>
        <thead><tr>
          <th>Tag</th><th className="num">Neue Subs</th><th className="num">Geprüft</th><th className="num">Geantwortet</th><th className="num">Gesehen, ignoriert</th>
          <th className="num">Nicht gesehen</th><th className="num">Keine Nachricht</th><th className="num">Quote</th>
          <th className="num">OM gesendet</th><th className="num">OM Antworten</th><th className="num">OM Quote</th>
        </tr></thead>
        <tbody>{[...ownDaily].reverse().map(d => {
          const om = omDaily.find(o => o.day === d.day)!;
          return <tr key={d.day}>
            <td>{fmtDay(d.day)}</td>
            <td className="num">{d.subs}</td>
            <td className="num">{d.checked}</td>
            <td className="num">{d.replied}</td>
            <td className="num">{d.seen}</td>
            <td className="num">{d.unseen}</td>
            <td className="num">{d.noMessage}</td>
            <td className="num"><strong>{pct(d.replied, d.checked)}</strong></td>
            <td className="num">{num(om.sent)}</td>
            <td className="num">{num(om.replied)}</td>
            <td className="num">{om.sent ? pct(om.replied ?? 0, om.sent) : '—'}</td>
          </tr>;
        })}</tbody>
      </table></div>
      <p className="muted small">
        Eigene Auswertung: Für jedes Erst-Abo des Tages wird der Chat gelesen. „Geantwortet“ = der Fan hat nach dem Abo geschrieben, „Gesehen, ignoriert“ = zwei Haken, keine Antwort,
        „Nicht gesehen“ = ein Haken. Rückkehrer sind nicht enthalten, sie bekommen keine Welcome-Message. Neue Abos werden {process.env.NEW_SUB_WINDOW_HOURS || 48} Stunden lang nachgeprüft, spätere Antworten kommen über den Webhook.
        OM-Spalten: Differenz der OnlyMonsters-Summen zwischen zwei Tagen; sie erscheinen ab dem zweiten Tag mit Abgleich, davor „—“.
      </p>
    </section>

    <section className="card">
      <h2>Aktive Welcome-Messages laut OnlyMonsters (seit Start)</h2>
      {current.length === 0
        ? <p className="muted">Noch kein Stand gespeichert. Klick auf „Jetzt aktualisieren“.</p>
        : <div className="table-wrap"><table>
          <thead><tr><th>Creator</th><th>Status</th><th>Seit</th><th className="num">Empfänger</th><th className="num">Gesendet</th><th className="num">Antworten</th><th className="num">Antwortquote</th><th>Stand</th></tr></thead>
          <tbody>{shownCreators.flatMap(c => current.filter(s => s.om_account_id === c.om_account_id).map(s => <tr key={s.campaign_id}>
            <td><strong>{creatorLabel(c)}</strong></td>
            <td><span className={`pill ${s.status === 'active' ? 'replied' : ''}`}>{s.status ?? '—'}</span></td>
            <td><LocalTime iso={s.campaign_created_at} withDate /></td>
            <td className="num">{num(s.targeted)}</td>
            <td className="num">{num(s.sent)}</td>
            <td className="num">{num(s.replied)}</td>
            <td className="num">{s.sent ? pct(s.replied ?? 0, s.sent) : '—'}</td>
            <td className="muted small"><LocalTime iso={s.taken_at} withDate /></td>
          </tr>))}</tbody>
        </table></div>}
      <p className="muted small">Zahlen zur ersten Welcome-Nachricht, wie in OnlyMonsters unter Auto Messages. OnlyMonsters zeigt dort teils eine niedrigere Quote, weil es auch Folge-Nachrichten mitzählt.
        Einzelne Fans: <Link className="link" href="/subs">Neue Subs</Link>.</p>
    </section>
  </AppShell>;
}
