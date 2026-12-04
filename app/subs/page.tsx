import { AppShell, requireMemberOrRedirect } from '@/components/app-shell';
import { FilterLinks } from '@/components/filters';
import { RefreshButton } from '@/components/refresh-button';
import { FanNotes } from '@/components/fan-notes';
import { Ago, LocalTime } from '@/components/local-time';
import { createClient } from '@/lib/supabase/server';
import { creatorLabel, loadCreators, requestTime, selectAll } from '@/lib/data';
import { NEW_SUB_ACTIONS, newSubWindowHours } from '@/lib/sync';
import { STATUS_LABEL, chatUrl, type WelcomeStatus } from '@/lib/welcome';

export const dynamic = 'force-dynamic';

type Sub = { om_account_id: number; fan_id: string; subscribed_at: string; price_gross: number | null; type: string | null; action: string | null };
type Welcome = { om_account_id: number; fan_id: string; subscribed_at: string; status: WelcomeStatus; welcome_sent_at: string | null; welcome_is_auto: boolean | null; first_fan_reply_at: string | null; last_chatter_id: number | null; checked_at: string };
type Fan = { om_account_id: number; fan_id: string; username: string | null; custom_name: string | null };

const FILTERS = [
  { value: 'open', label: 'Offen' },
  { value: 'unseen', label: 'Nicht gesehen' },
  { value: 'seen', label: 'Gesehen, ignoriert' },
  { value: 'replied', label: 'Beantwortet' },
  { value: 'all', label: 'Alle' },
];

const ORDER: Record<WelcomeStatus | 'pending', number> = { unseen: 0, seen: 1, no_message: 2, pending: 3, replied: 4 };

export default async function NewSubs({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const member = await requireMemberOrRedirect();
  const params = await searchParams;
  const filter = FILTERS.some(f => f.value === params.status) ? params.status! : 'open';
  const creatorFilter = params.creator ? Number(params.creator) : null;
  const hours = newSubWindowHours();
  const now = requestTime();
  const since = new Date(now - hours * 3600_000).toISOString();

  const db = await createClient();
  const [creators, subs, welcome, members] = await Promise.all([
    loadCreators(db),
    selectAll<Sub>((a, b) => db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at, price_gross, type, action').gte('subscribed_at', since).in('action', NEW_SUB_ACTIONS).order('subscribed_at', { ascending: false }).range(a, b)),
    selectAll<Welcome>((a, b) => db.from('bt_welcome_status').select('*').gte('subscribed_at', new Date(Date.parse(since) - 3600_000).toISOString()).range(a, b)),
    db.from('bt_om_members').select('id, name, custom_name'),
  ]);
  const fanIds = [...new Set(subs.map(s => s.fan_id))];
  const fans = fanIds.length
    ? await selectAll<Fan>((a, b) => db.from('bt_fans').select('om_account_id, fan_id, username, custom_name').in('fan_id', fanIds).range(a, b))
    : [];

  const creatorById = new Map(creators.map(c => [c.om_account_id, c]));
  const welcomeByKey = new Map(welcome.map(w => [`${w.om_account_id}:${w.fan_id}`, w]));
  const fanByKey = new Map(fans.map(f => [`${f.om_account_id}:${f.fan_id}`, f]));
  const memberName = new Map((members.data ?? []).map(m => [Number(m.id), m.custom_name || m.name]));

  // je Fan und Creator nur das jüngste Abo
  const latest = new Map<string, Sub>();
  for (const s of subs) if (!latest.has(`${s.om_account_id}:${s.fan_id}`)) latest.set(`${s.om_account_id}:${s.fan_id}`, s);

  const rows = [...latest.values()]
    .filter(s => creatorFilter === null || s.om_account_id === creatorFilter)
    .map(s => {
      const w = welcomeByKey.get(`${s.om_account_id}:${s.fan_id}`);
      const status: WelcomeStatus | 'pending' = w ? w.status : 'pending';
      return { sub: s, welcome: w, status, fan: fanByKey.get(`${s.om_account_id}:${s.fan_id}`), creator: creatorById.get(s.om_account_id) };
    })
    .filter(r => filter === 'all'
      || (filter === 'open' && r.status !== 'replied')
      || r.status === filter)
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || Date.parse(b.sub.subscribed_at) - Date.parse(a.sub.subscribed_at));

  const counts = [...latest.values()]
    .filter(s => creatorFilter === null || s.om_account_id === creatorFilter)
    .reduce<Record<string, number>>((acc, s) => {
      const st = welcomeByKey.get(`${s.om_account_id}:${s.fan_id}`)?.status ?? 'pending';
      acc[st] = (acc[st] ?? 0) + 1; acc.all = (acc.all ?? 0) + 1; return acc;
    }, {});

  const baseParams = { creator: params.creator, status: filter };

  return <AppShell active="subs" who={member.name || member.user.email || ''}>
    <div className="page-head">
      <div>
        <h1>Neue Subs</h1>
        <p className="muted small">Letzte {hours} Stunden · {counts.all ?? 0} Subs · {counts.replied ?? 0} beantwortet · {counts.seen ?? 0} gesehen, ignoriert · {counts.unseen ?? 0} nicht gesehen</p>
      </div>
      <RefreshButton />
    </div>

    <div className="filters">
      <FilterLinks base="/subs" param="status" current={filter} params={baseParams} options={FILTERS} />
      <FilterLinks base="/subs" param="creator" current={params.creator ?? ''} params={baseParams}
        options={[{ value: '', label: 'Alle Creator' }, ...creators.map(c => ({ value: String(c.om_account_id), label: creatorLabel(c) }))]} />
    </div>

    <section className="card">
      {rows.length === 0
        ? <p className="muted">Keine Subs für diesen Filter.</p>
        : <div className="table-wrap"><table>
          <thead><tr><th>Fan</th><th>Creator</th><th>Abonniert</th><th>Abo</th><th>Welcome-Message</th><th>Letzter Chatter</th><th></th></tr></thead>
          <tbody>{rows.map(r => {
            const link = r.creator ? chatUrl(r.creator.platform, r.sub.fan_id) : null;
            const fanName = r.fan?.custom_name || r.fan?.username || `Fan ${r.sub.fan_id}`;
            return <tr key={`${r.sub.om_account_id}:${r.sub.fan_id}`}>
              <td><strong>{fanName}</strong>{r.fan?.username && r.fan.username !== fanName && <div className="muted small">@{r.fan.username}</div>}<FanNotes account={r.sub.om_account_id} fan={r.sub.fan_id} /></td>
              <td>{creatorLabel(r.creator)}</td>
              <td><Ago iso={r.sub.subscribed_at} now={now} /><div className="muted small"><LocalTime iso={r.sub.subscribed_at} withDate /></div></td>
              <td>{r.sub.price_gross === 0 ? 'Gratis/Trial' : r.sub.price_gross != null ? `$${r.sub.price_gross}` : '—'}{r.sub.type && <div className="muted small">{r.sub.type}</div>}</td>
              <td>
                <span className={`pill ${r.status}`}>{r.status === 'pending' ? 'Noch nicht geprüft' : STATUS_LABEL[r.status]}</span>
                {r.welcome?.first_fan_reply_at && <div className="muted small">Antwort <LocalTime iso={r.welcome.first_fan_reply_at} withDate /></div>}
                {r.welcome && r.status !== 'replied' && <div className="muted small">geprüft <Ago iso={r.welcome.checked_at} now={now} /></div>}
              </td>
              <td>{r.welcome?.last_chatter_id ? memberName.get(r.welcome.last_chatter_id) ?? `#${r.welcome.last_chatter_id}` : <span className="muted">—</span>}</td>
              <td>{link
                ? <a className="btn primary small" href={link} target="_blank" rel="noopener noreferrer">Chat öffnen</a>
                : <span className="muted small">kein Link</span>}</td>
            </tr>;
          })}</tbody>
        </table></div>}
    </section>
    <p className="muted small">Rückkehrer (erneutes Abo) stehen nicht in der Liste, weil sie keine Welcome-Message bekommen. „Gesehen“ heißt: OnlyFans zeigt zwei Haken bei mindestens einer unserer Nachrichten seit dem Abo. Der Chat-Button öffnet den Fan-Chat auf OnlyFans; in der OnlyMonsters-Browser-App landet er in der Session des Creators.</p>
  </AppShell>;
}
