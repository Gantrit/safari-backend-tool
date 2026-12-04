import 'server-only';
import { createAdminClient } from '@/lib/supabase/server';
import { getChatMessages, getFan, listAccounts, listAutoMessageCampaigns, listMembers, listUserMetrics, listSubscriptions, listTransactions, type OmAccount } from '@/lib/om';
import { dayRangeUtc } from '@/lib/time';
import { computeWelcomeStatus } from '@/lib/welcome';

type Db = ReturnType<typeof createAdminClient>;

const num = (value: unknown) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

// OnlyMonsters: action 'subscribe' = neuer Fan, 'return' = Rückkehrer, 'webhook' = Platzhalter aus dem
// new_subscriber-Webhook. Auch Rückkehrer werden geprüft (gesehen / beantwortet seit dem erneuten Abo).
export const NEW_SUB_ACTIONS = ['subscribe', 'return', 'webhook'];

export function newSubWindowHours() {
  const value = Number(process.env.NEW_SUB_WINDOW_HOURS);
  return Number.isFinite(value) && value > 0 ? value : 48;
}

async function check<T extends { error: { message: string } | null }>(promise: PromiseLike<T>, what: string) {
  const result = await promise;
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result;
}

export async function syncCreators(db: Db) {
  const accounts = await listAccounts();
  if (!accounts.length) throw new Error('OnlyMonsters lieferte keine Accounts');
  await check(db.from('bt_creators').upsert(accounts.map(a => ({
    om_account_id: a.id,
    platform: a.platform.toLowerCase(),
    platform_account_id: String(a.platform_account_id),
    username: a.username ?? null,
    name: a.name ?? null,
    avatar: a.avatar ?? null,
    active: true,
    updated_at: new Date().toISOString(),
  })), { onConflict: 'om_account_id' }), 'Creator speichern');
  return accounts;
}

export async function syncMembers(db: Db) {
  const members = await listMembers();
  if (members.length) {
    await check(db.from('bt_om_members').upsert(members.map(m => ({
      id: m.id, name: m.name ?? null, custom_name: m.customName ?? null, updated_at: new Date().toISOString(),
    })), { onConflict: 'id' }), 'Mitarbeiter speichern');
  }
  return members.length;
}

async function syncAccountRange(db: Db, account: OmAccount, start: string, end: string) {
  const [subs, txs] = await Promise.all([listSubscriptions(account, start, end), listTransactions(account, start, end)]);
  const subRows = subs
    .filter(s => s.fan?.id != null && s.subscribed_at)
    .map(s => ({
      om_account_id: account.id,
      fan_id: String(s.fan!.id),
      subscribed_at: s.subscribed_at!,
      expires_at: s.expires_at ?? null,
      price_gross: num(s.price_gross),
      regular_price_gross: num(s.regular_price_gross),
      action: s.action ?? null,
      type: s.type ?? null,
      synced_at: new Date().toISOString(),
    }));
  const txRows = txs
    .filter(t => t.id && t.timestamp && num(t.amount) !== null)
    .map(t => ({
      id: String(t.id),
      om_account_id: account.id,
      fan_id: t.fan?.id != null ? String(t.fan.id) : null,
      amount: num(t.amount)!,
      type: t.type ?? null,
      status: t.status ?? null,
      occurred_at: t.timestamp!,
      synced_at: new Date().toISOString(),
    }));
  for (let i = 0; i < subRows.length; i += 500) {
    await check(db.from('bt_subscriptions').upsert(subRows.slice(i, i + 500), { onConflict: 'om_account_id,fan_id,subscribed_at' }), 'Subs speichern');
  }
  // Webhook-Platzhalter durch die echten Abo-Zeilen ersetzen.
  const syncedFans = [...new Set(subRows.map(r => r.fan_id))];
  for (let i = 0; i < syncedFans.length; i += 200) {
    await check(db.from('bt_subscriptions').delete().eq('om_account_id', account.id).eq('action', 'webhook')
      .in('fan_id', syncedFans.slice(i, i + 200)), 'Platzhalter entfernen');
  }
  for (let i = 0; i < txRows.length; i += 500) {
    await check(db.from('bt_transactions').upsert(txRows.slice(i, i + 500), { onConflict: 'id' }), 'Transaktionen speichern');
  }
  return { subscriptions: subRows.length, transactions: txRows.length };
}

// Prüft für alle Subs im Fenster den Welcome-Status. Bereits beantwortete Abos werden übersprungen.
export async function refreshWelcomeStatus(db: Db, hours = newSubWindowHours(), budgetMs = 200_000) {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  const { data: subs } = await check(
    db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at').gte('subscribed_at', since).in('action', NEW_SUB_ACTIONS).order('subscribed_at', { ascending: false }),
    'Subs lesen',
  );
  const latest = new Map<string, { om_account_id: number; fan_id: string; subscribed_at: string }>();
  for (const s of subs ?? []) {
    const key = `${s.om_account_id}:${s.fan_id}`;
    if (!latest.has(key)) latest.set(key, s);
  }
  const { data: existing } = await check(
    db.from('bt_welcome_status').select('om_account_id, fan_id, subscribed_at, status, checked_at').gte('subscribed_at', since),
    'Welcome-Status lesen',
  );
  const done = new Set((existing ?? [])
    .filter(e => e.status === 'replied')
    .map(e => `${e.om_account_id}:${e.fan_id}:${Date.parse(e.subscribed_at)}`));
  const { data: knownFans } = await check(db.from('bt_fans').select('om_account_id, fan_id, username'), 'Fans lesen');
  const named = new Set((knownFans ?? []).filter(f => f.username).map(f => `${f.om_account_id}:${f.fan_id}`));

  // Nie geprüfte Subs zuerst, danach die am längsten nicht geprüften.
  const lastChecked = new Map((existing ?? []).map(e => [`${e.om_account_id}:${e.fan_id}`, Date.parse(e.checked_at)]));
  const todo = [...latest.values()]
    .filter(s => !done.has(`${s.om_account_id}:${s.fan_id}:${Date.parse(s.subscribed_at)}`))
    .sort((a, b) => (lastChecked.get(`${a.om_account_id}:${a.fan_id}`) ?? 0) - (lastChecked.get(`${b.om_account_id}:${b.fan_id}`) ?? 0));
  // OnlyMonsters erlaubt 1 Chat-Abruf pro Sekunde und Creator; Zeitbudget unter dem Vercel-Limit halten.
  const deadline = Date.now() + budgetMs;
  const byAccount = new Map<number, typeof todo>();
  for (const s of todo) byAccount.set(s.om_account_id, [...(byAccount.get(s.om_account_id) ?? []), s]);

  let checked = 0;
  let postponed = 0;
  const errors: string[] = [];
  await Promise.all([...byAccount.entries()].map(async ([accountId, list]) => {
    for (const s of list) {
      if (Date.now() > deadline) { postponed++; continue; }
      try {
        const messages = await getChatMessages(accountId, s.fan_id);
        const r = computeWelcomeStatus(s.subscribed_at, messages);
        await check(db.from('bt_welcome_status').upsert({
          om_account_id: accountId,
          fan_id: s.fan_id,
          subscribed_at: s.subscribed_at,
          status: r.status,
          welcome_sent_at: r.welcomeSentAt,
          welcome_is_auto: r.welcomeIsAuto,
          first_fan_reply_at: r.firstFanReplyAt,
          last_outgoing_at: r.lastOutgoingAt,
          last_chatter_id: r.lastChatterId,
          checked_at: new Date().toISOString(),
        }, { onConflict: 'om_account_id,fan_id' }), 'Welcome-Status speichern');
        if (!named.has(`${accountId}:${s.fan_id}`)) {
          // Fan-Name ist nur Komfort: ein Fehler hier darf den Welcome-Status nicht als Fehler zählen.
          const fan = await getFan(accountId, s.fan_id).catch(() => null);
          if (fan) await check(db.from('bt_fans').upsert({
            om_account_id: accountId, fan_id: s.fan_id, username: fan.username ?? null, custom_name: fan.custom_name ?? null,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'om_account_id,fan_id' }), 'Fan speichern');
        }
        checked++;
      } catch (error) {
        errors.push(`${accountId}/${s.fan_id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }));
  return { checked, postponed, skippedReplied: latest.size - todo.length, errors };
}

// Chatter-Kennzahlen je Kalendertag (APP_TIMEZONE); der laufende Tag wird bei jedem Sync überschrieben.
export async function syncChatterDays(db: Db, days: number) {
  const tz = process.env.APP_TIMEZONE || 'Europe/Berlin';
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    keys.push(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() - i * 86400_000)));
  }
  let rows = 0;
  for (const day of [...new Set(keys)]) {
    const { from, to } = dayRangeUtc(day, tz);
    const metrics = await listUserMetrics(from, to);
    if (!metrics.length) continue;
    await check(db.from('bt_chatter_daily').upsert(metrics.map(m => ({
      day, user_id: m.user_id, creator_ids: m.creator_ids ?? null, metrics: m, synced_at: new Date().toISOString(),
    })), { onConflict: 'day,user_id' }), 'Chatter-Kennzahlen speichern');
    rows += metrics.length;
  }
  return rows;
}

// Stand der Welcome-Message-Kampagnen sichern; die Differenz zweier Stände ergibt die Tageszahlen.
export async function snapshotAutoMessages(db: Db, accounts: OmAccount[]) {
  const errors: string[] = [];
  let saved = 0;
  const takenAt = new Date().toISOString();
  for (const account of accounts) {
    try {
      const campaigns = (await listAutoMessageCampaigns(account.id)).filter(c => c.trigger === 'welcome_message');
      if (!campaigns.length) continue;
      await check(db.from('bt_auto_message_snapshots').insert(campaigns.map(c => ({
        om_account_id: account.id,
        campaign_id: String(c.id),
        trigger: c.trigger,
        status: c.status,
        campaign_created_at: c.created_at ?? null,
        taken_at: takenAt,
        targeted: c.targeted_sends_count ?? null,
        sent: c.first_message_stats?.sent_messages_count ?? null,
        unsent: c.first_message_stats?.unsent_messages_count ?? null,
        replied: c.first_message_stats?.replied_messages_count ?? null,
        purchased: c.first_message_stats?.purchased_messages_count ?? null,
        purchased_gross: c.first_message_stats?.purchased_amount_gross ?? null,
        follow_up: c.follow_up_message_stats ?? null,
      }))), 'Welcome-Kampagnen speichern');
      saved += campaigns.length;
    } catch (e) {
      errors.push(`Welcome-Kampagnen ${account.username ?? account.id}: ${(e as Error).message}`);
    }
  }
  return { saved, errors };
}

type Defer = (task: () => Promise<void>) => void;

// defer: langsame Teile (Welcome-Kampagnen, Chat-Prüfung mit 1 Abruf/Sekunde) laufen nach der Antwort weiter,
// damit "Jetzt aktualisieren" nach wenigen Sekunden fertig ist.
export async function runSync(kind: 'cron' | 'manual', days: number, defer?: Defer) {
  const db = createAdminClient();
  const { data: run, error: runError } = await db.from('bt_sync_runs').insert({ kind }).select('id').single();
  // Ohne Schreibrecht (z. B. falscher Service-Role-Key) sofort abbrechen statt minutenlang OnlyMonsters abzufragen.
  if (runError) throw new Error(`Supabase-Schreibzugriff fehlgeschlagen (SUPABASE_SERVICE_ROLE_KEY prüfen): ${runError.message}`);
  const detail: Record<string, unknown> = {};
  const errors: string[] = [];
  const finish = async () => {
    const status = errors.length ? 'partial' : 'success';
    if (run) await db.from('bt_sync_runs').update({ finished_at: new Date().toISOString(), status, detail: { ...detail, errors } }).eq('id', run.id);
    return status;
  };
  let accounts: OmAccount[];
  try {
    accounts = await syncCreators(db);
    detail.creators = accounts.length;
    const end = new Date().toISOString();
    const start = new Date(Date.now() - days * 86400_000).toISOString();
    const perAccount: Record<string, unknown> = {};
    const { count } = await db.from('bt_chatter_daily').select('day', { count: 'exact', head: true });
    // Rate-Limit gilt pro Creator: Creator parallel abfragen, Chatter-Kennzahlen gleichzeitig.
    await Promise.all([
      syncMembers(db).then(n => { detail.members = n; }, e => { errors.push(`Mitarbeiter: ${(e as Error).message}`); }),
      ...accounts.map(account => syncAccountRange(db, account, start, end)
        .then(r => { perAccount[account.username ?? String(account.id)] = r; }, e => { errors.push(`${account.username ?? account.id}: ${(e as Error).message}`); })),
      // täglicher Cron und der erste Lauf holen 30 Tage nach, der Button nur die letzten Tage
      syncChatterDays(db, kind === 'cron' || !count ? 30 : days)
        .then(n => { detail.chatterRows = n; }, e => { errors.push(`Chatter: ${(e as Error).message}`); }),
    ]);
    detail.accounts = perAccount;
  } catch (e) {
    errors.push((e as Error).message);
    if (run) await db.from('bt_sync_runs').update({ finished_at: new Date().toISOString(), status: 'failed', detail: { ...detail, errors } }).eq('id', run.id);
    throw e;
  }

  const slow = async () => {
    try {
      const campaigns = await snapshotAutoMessages(db, accounts);
      detail.welcomeCampaigns = campaigns.saved;
      errors.push(...campaigns.errors);
      const welcome = await refreshWelcomeStatus(db);
      detail.welcome = { checked: welcome.checked, postponed: welcome.postponed, skippedReplied: welcome.skippedReplied };
      errors.push(...welcome.errors);
    } catch (e) {
      errors.push((e as Error).message);
    }
    await finish();
  };
  if (defer) {
    defer(slow);
    return { status: errors.length ? 'partial' : 'success', background: true, ...detail, errors };
  }
  await slow();
  return { status: errors.length ? 'partial' : 'success', background: false, ...detail, errors };
}
