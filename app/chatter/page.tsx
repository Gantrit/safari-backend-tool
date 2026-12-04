import { AppShell, requireMemberOrRedirect } from '@/components/app-shell';
import { FilterLinks } from '@/components/filters';
import { RefreshButton } from '@/components/refresh-button';
import { LineChart } from '@/components/charts';
import { createClient } from '@/lib/supabase/server';
import { APP_TZ, lastDays, money, pct, selectAll } from '@/lib/data';

export const dynamic = 'force-dynamic';

type Row = { day: string; user_id: number; metrics: Record<string, number | null> };
type Member = { id: number; name: string | null; custom_name: string | null };

const RANGES = [{ value: '1', label: 'Heute' }, { value: '7', label: '7 Tage' }, { value: '30', label: '30 Tage' }];
const COLORS = ['var(--accent)', 'var(--teal)', 'var(--pink)', 'var(--violet)', 'var(--blue)', 'var(--green)'];

const n = (m: Record<string, number | null>, key: string) => Number(m[key] ?? 0) || 0;
const duration = (sec: number) => {
  if (!sec) return '—';
  if (sec < 60) return `${Math.round(sec)} s`;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  return `${Math.floor(sec / 3600)} h ${Math.round((sec % 3600) / 60)} min`;
};

// Umsatz, den OnlyMonsters dem Chatter zuordnet: verkaufte Nachrichten, Posts und Trinkgeld
const revenueOf = (m: Record<string, number | null>) => n(m, 'sold_messages_price_sum') + n(m, 'sold_posts_price_sum') + n(m, 'tips_amount_sum');

export default async function Chatter({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const member = await requireMemberOrRedirect();
  const params = await searchParams;
  const range = RANGES.some(r => r.value === params.range) ? Number(params.range) : 7;
  const days = lastDays(range);

  const db = await createClient();
  const [rows, members] = await Promise.all([
    selectAll<Row>((a, b) => db.from('bt_chatter_daily').select('day, user_id, metrics').gte('day', days[0]).order('day').range(a, b)),
    db.from('bt_om_members').select('id, name, custom_name'),
  ]);
  const nameOf = new Map(((members.data ?? []) as Member[]).map(m => [Number(m.id), m.custom_name || m.name || `#${m.id}`]));

  const byUser = new Map<number, Row[]>();
  for (const r of rows) byUser.set(Number(r.user_id), [...(byUser.get(Number(r.user_id)) ?? []), r]);

  const stats = [...byUser.entries()].map(([userId, list]) => {
    const sum = (key: string) => list.reduce((s, r) => s + n(r.metrics, key), 0);
    const revenue = list.reduce((s, r) => s + revenueOf(r.metrics), 0);
    const workSec = sum('work_time');
    return {
      userId, name: nameOf.get(userId) ?? `#${userId}`,
      revenue,
      soldMessages: sum('sold_messages_count'),
      soldMessagesSum: sum('sold_messages_price_sum'),
      ppvSent: sum('paid_messages_count'),
      tips: sum('tips_amount_sum'),
      soldPosts: sum('sold_posts_price_sum'),
      messages: sum('messages_count'),
      chats: sum('chats_count'),
      replyAvg: sum('reply_time_count') ? sum('reply_time_sum_sec') / sum('reply_time_count') : 0,
      workSec,
      perDay: days.map(d => { const r = list.find(x => x.day === d); return r ? revenueOf(r.metrics) : 0; }),
    };
  }).filter(s => s.messages > 0 || s.revenue > 0).sort((a, b) => b.revenue - a.revenue);

  const total = stats.reduce((a, s) => ({ revenue: a.revenue + s.revenue, sold: a.sold + s.soldMessages, sent: a.sent + s.ppvSent, messages: a.messages + s.messages }),
    { revenue: 0, sold: 0, sent: 0, messages: 0 });
  const top = stats.slice(0, COLORS.length);
  const baseParams = { range: String(range) };

  return <AppShell active="chatter" who={member.name || member.user.email || ''}>
    <div className="page-head">
      <div>
        <h1>Chatter</h1>
        <p className="muted small">Kennzahlen pro Chatter aus OnlyMonsters, Tage nach {APP_TZ}.</p>
      </div>
      <div className="head-actions">
        <FilterLinks base="/chatter" param="range" current={String(range)} params={baseParams} options={RANGES} />
        <RefreshButton />
      </div>
    </div>

    {rows.length === 0 && <div className="card notice">Noch keine Chatter-Daten. Klick auf „Jetzt aktualisieren“; der erste Abgleich holt die letzten 30 Tage.</div>}

    <section className="kpis">
      <div className="kpi"><span>Umsatz durch Chatter</span><strong>{money(total.revenue)}</strong><small>Nachrichten, Posts, Trinkgeld</small></div>
      <div className="kpi"><span>Verkaufte PPVs</span><strong>{total.sold}</strong><small>von {total.sent} gesendeten · {pct(total.sold, total.sent)}</small></div>
      <div className="kpi"><span>Nachrichten</span><strong>{new Intl.NumberFormat('de-DE').format(total.messages)}</strong></div>
      <div className="kpi"><span>Aktive Chatter</span><strong>{stats.length}</strong></div>
    </section>

    {range > 1 && top.length > 0 && <section className="card">
      <div className="chart-head"><h2>Umsatz pro Tag</h2>
        <div className="legend">{top.map((s, i) => <span key={s.userId}><i style={{ background: COLORS[i] }} />{s.name}</span>)}</div></div>
      <LineChart width={1200} height={260} format={v => money(v)}
        labels={days.map(d => new Date(`${d}T12:00:00Z`).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }))}
        series={top.map((s, i) => ({ name: s.name, color: COLORS[i], values: s.perDay }))} />
    </section>}

    <section className="card">
      <h2>Pro Chatter</h2>
      <div className="table-wrap"><table>
        <thead><tr>
          <th>Chatter</th><th className="num">Umsatz</th><th className="num">PPV verkauft</th><th className="num">PPV gesendet</th><th className="num">Kaufquote</th>
          <th className="num">PPV-Umsatz</th><th className="num">Trinkgeld</th><th className="num">Nachrichten</th><th className="num">Chats</th>
          <th className="num">Ø Antwortzeit</th><th className="num">Arbeitszeit</th><th className="num">Umsatz/Std.</th>
        </tr></thead>
        <tbody>{stats.map(s => <tr key={s.userId}>
          <td><strong>{s.name}</strong></td>
          <td className="num"><strong>{money(s.revenue)}</strong></td>
          <td className="num">{s.soldMessages}</td>
          <td className="num">{s.ppvSent}</td>
          <td className="num">{pct(s.soldMessages, s.ppvSent)}</td>
          <td className="num">{money(s.soldMessagesSum)}</td>
          <td className="num">{money(s.tips)}</td>
          <td className="num">{new Intl.NumberFormat('de-DE').format(s.messages)}</td>
          <td className="num">{s.chats}</td>
          <td className="num">{duration(s.replyAvg)}</td>
          <td className="num">{duration(s.workSec)}</td>
          <td className="num">{s.workSec > 0 ? money(s.revenue / (s.workSec / 3600)) : '—'}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="muted small">Quelle: OnlyMonsters Team-Kennzahlen. Umsatz = verkaufte Nachrichten + verkaufte Posts + Trinkgeld, die OnlyMonsters dem Chatter zuordnet.
        Kaufquote = verkaufte ÷ gesendete PPVs. Arbeitszeit aus der OnlyMonsters-Schichtzeit. Chatter ohne Aktivität im Zeitraum sind ausgeblendet.</p>
    </section>
  </AppShell>;
}
