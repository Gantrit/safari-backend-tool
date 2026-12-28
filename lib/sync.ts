import 'server-only';
import { createAdminClient } from '@/lib/supabase/server';
import { getChatMessages, getChatMessagesPage, getFanNotes, listAccounts, listActiveFans, listAutoMessageCampaigns, listMassMessages, listMembers, listPriorityCampaigns, listUserMetrics, listSubscriptions, listTransactions, markChatUnread, type OmAccount } from '@/lib/om';
import { dayRangeUtc } from '@/lib/time';
import { computeChatState, computeWelcomeStatus } from '@/lib/welcome';
import { welcomeQueue, type WelcomeCheck, type WelcomeSub } from '@/lib/welcome-queue';
import { dayKey, selectAll } from '@/lib/data';
import { loadSetting } from '@/lib/settings-data';
import { uniqueBy } from '@/lib/unique';
import { checkNotes, parseNotesTemplate } from '@/lib/targets';
import { checkSpenderNotes, collectOmNotes, saveOmNotes } from '@/lib/notes-store';
import { catchUpDays, planCreators, rangeStart, type StoredCreator } from '@/lib/creator-sync';
import { mergeChatState, pickChatsToRefresh } from '@/lib/insights';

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

/** errors: ein Creator, der sich nicht umhängen lässt, wird übersprungen, statt den ganzen Abgleich zu stoppen. */
export async function syncCreators(db: Db) {
  const listed = await listAccounts();
  if (!listed.length) throw new Error('OnlyMonsters lieferte keine Accounts');
  const { data: stored } = await check(db.from('bt_creators').select('om_account_id, platform, platform_account_id, active, updated_at'), 'Creator lesen');
  const plan = planCreators(listed, (stored ?? []) as StoredCreator[]);
  const errors: string[] = [];
  const blocked = new Set<number>();
  // In OnlyMonsters neu verbunden = neue ID: vorhandene Daten auf die neue ID umhängen (Migration 015).
  for (const { from, to } of plan.rekey) {
    const { error } = await db.rpc('bt_rekey_creator', { p_old: from, p_new: to });
    if (error) { blocked.add(to); errors.push(`Creator ${from} → ${to} umhängen: ${error.message}`); }
  }
  const accounts = plan.accounts.filter(a => !blocked.has(a.id));
  if (!accounts.length) throw new Error(errors.join('; '));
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
  // Nicht mehr von OnlyMonsters geliefert → inaktiv (Daten bleiben). Ausgeblendete Creator (archived) werden nicht mehr abgeglichen.
  await check(db.from('bt_creators').update({ active: false, updated_at: new Date().toISOString() })
    .not('om_account_id', 'in', `(${accounts.map(a => a.id).join(',')})`).eq('active', true), 'Creator deaktivieren');
  const { data: hidden } = await db.from('bt_creators').select('om_account_id').eq('archived', true);
  const skip = new Set((hidden ?? []).map(r => Number(r.om_account_id)));
  return { accounts: accounts.filter(a => !skip.has(a.id)), resumeFrom: plan.resumeFrom, rekeyed: plan.rekey.filter(k => !blocked.has(k.to)), errors };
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
  // Doppelte Einträge (überlappende Seiten) vorher entfernen: Postgres bricht sonst das ganze Speichern ab.
  const subRows = uniqueBy(subs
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
    })), r => `${r.fan_id}:${Date.parse(r.subscribed_at)}`);
  const txRows = uniqueBy(txs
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
    })), r => r.id);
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

type ScanInfo = { fan_scan_at: string; scanned_from: string | null; scan_complete: boolean };

export async function saveChatState(db: Db, accountId: number, fanId: string, chat: ReturnType<typeof computeChatState>, scan?: ScanInfo) {
  if (!chat.lastFanMsgAt && !chat.lastOurMsgAt && !scan) return;
  const { data: prev } = await db.from('bt_chat_state').select('last_fan_msg_at, last_our_msg_at, last_ppv_sent_at, last_ppv_price, last_chatter_at')
    .eq('om_account_id', accountId).eq('fan_id', fanId).maybeSingle();
  const merged = mergeChatState(prev, {
    last_fan_msg_at: chat.lastFanMsgAt, last_our_msg_at: chat.lastOurMsgAt,
    last_ppv_sent_at: chat.lastPpvSentAt, last_ppv_price: chat.lastPpvPrice,
  });
  // Zuständiger Chatter: nur überschreiben, wenn die gelesene Chatter-Nachricht neuer ist.
  const chatter = chat.lastChatterId != null && chat.lastChatterAt
    && (!prev?.last_chatter_at || Date.parse(chat.lastChatterAt) > Date.parse(prev.last_chatter_at))
    ? { last_chatter_id: chat.lastChatterId, last_chatter_at: chat.lastChatterAt } : {};
  await check(db.from('bt_chat_state').upsert({
    om_account_id: accountId, fan_id: fanId, ...merged, ...chatter, ...(scan ?? {}),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'om_account_id,fan_id' }), 'Chat-Stand speichern');
}

/**
 * Liest einen Chat so weit zurück, bis eine Nachricht des Fans auftaucht (höchstens `maxPages` Seiten, falls
 * OnlyMonsters einen Cursor liefert), speichert den Stand und setzt den Chat wieder auf ungelesen, wenn der Fan zuletzt schrieb.
 */
export async function scanFanChat(db: Db, accountId: number, fanId: string, maxPages = 3) {
  const all: Awaited<ReturnType<typeof getChatMessagesPage>>['items'] = [];
  let cursor: string | undefined;
  let complete = false;
  for (let page = 0; page < maxPages; page++) {
    const res = await getChatMessagesPage(accountId, fanId, 100, cursor);
    all.push(...res.items);
    if (!res.hasMore || !res.items.length) { complete = true; break; }
    if (res.items.some(m => !m.is_sent_by_me) || !res.cursor) break;
    cursor = res.cursor;
  }
  const chat = computeChatState(all);
  let restored = false;
  if (chat.fanWroteLast) {
    await markChatUnread(accountId, fanId);
    restored = true;
  }
  const oldest = all.map(m => m.created_at).filter(x => Number.isFinite(Date.parse(x))).sort()[0] ?? null;
  await saveChatState(db, accountId, fanId, chat, { fan_scan_at: new Date().toISOString(), scanned_from: oldest, scan_complete: complete });
  return { restored };
}

/**
 * „Last chat“ für alle Fans: liest einmal den Chat jedes Käufers (höchste Ausgaben zuerst) und jedes aktiven Abos,
 * dessen Chat noch nie tief gelesen wurde. Danach bleibt der Stand ohne erneutes Lesen richtig: wer wieder schreibt,
 * steht in der 2-Tage-Liste aktiver Fans (refreshActiveChats) bzw. kommt per Webhook.
 */
export async function backfillFanChats(db: Db, accounts: OmAccount[], deadline: number, only?: { om_account_id: number; fan_id: string }[]) {
  const errors: string[] = [];
  let checked = 0, restoredUnread = 0, open = 0;
  await Promise.all(accounts.map(async account => {
    try {
      let ids: string[];
      if (only) ids = only.filter(o => o.om_account_id === account.id).map(o => o.fan_id);
      else {
        const now = new Date().toISOString();
        const [buyers, subs] = await Promise.all([
          selectAll<{ fan_id: string }>(() => db.from('bt_fan_summary').select('fan_id').eq('om_account_id', account.id).gt('spent', 0)
            .order('spent', { ascending: false }), ['om_account_id', 'fan_id']),
          selectAll<{ fan_id: string }>(() => db.from('bt_fan_summary').select('fan_id').eq('om_account_id', account.id).gt('expires_at', now)
            .order('last_join_at', { ascending: false, nullsFirst: false }), ['om_account_id', 'fan_id']),
        ]);
        ids = [...new Set([...buyers, ...subs].map(r => String(r.fan_id)))];
      }
      if (!ids.length) return;
      const scanned = new Set<string>();
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await db.from('bt_chat_state').select('fan_id').eq('om_account_id', account.id)
          .in('fan_id', ids.slice(i, i + 200)).not('fan_scan_at', 'is', null);
        for (const r of data ?? []) scanned.add(String(r.fan_id));
      }
      const todo = ids.filter(id => !scanned.has(id));
      for (const fanId of todo) {
        if (Date.now() > deadline) { open++; continue; }
        try {
          const r = await scanFanChat(db, account.id, fanId);
          if (r.restored) restoredUnread++;
          checked++;
        } catch (e) {
          errors.push(`Chat-Historie ${account.id}/${fanId}: ${(e as Error).message}`);
          if (errors.length > 20) return;
        }
      }
    } catch (e) {
      errors.push(`Chat-Historie ${account.username ?? account.id}: ${(e as Error).message}`);
    }
  }));
  return { checked, restoredUnread, open, errors };
}

// Fan-Namen holt lib/fan-names.ts (eigenes Limit).
// So weit zurück holt der Welcome-Check nie geprüfte Abos nach (z. B. nach einem Ausfall des Abgleichs).
const WELCOME_CATCH_UP_HOURS = 7 * 24;
// Eine Antwort dauert rund 2 s: Abrufe je Creator überlappen sich, damit wirklich einer pro Sekunde startet (Abstand hält getChatMessages ein).
const WELCOME_WORKERS = 3;
const WELCOME_MAX_ERRORS = 5;

/**
 * Welcome-Status der neuen Subs: zuerst nie geprüfte der letzten 7 Tage, danach unbeantwortete im Fenster (NEW_SUB_WINDOW_HOURS) erneut.
 * minAgeMs: vor Kurzem geprüfte Subs auslassen.
 */
export async function refreshWelcomeStatus(db: Db, budgetMs = 200_000, minAgeMs = 0) {
  const recheckHours = newSubWindowHours();
  const since = new Date(Date.now() - Math.max(recheckHours, WELCOME_CATCH_UP_HOURS) * 3600_000).toISOString();
  // Seitenweise lesen: Supabase liefert höchstens 1.000 Zeilen pro Abfrage, eine Woche hat mehr neue Subs.
  const [subs, checks, active] = await Promise.all([
    selectAll<WelcomeSub>(() => db.from('bt_subscriptions').select('om_account_id, fan_id, subscribed_at').gte('subscribed_at', since)
      .in('action', NEW_SUB_ACTIONS), ['id']),
    selectAll<WelcomeCheck>(() => db.from('bt_welcome_status').select('om_account_id, fan_id, subscribed_at, status, checked_at').gte('subscribed_at', since)
      , ['om_account_id', 'fan_id']),
    check(db.from('bt_creators').select('om_account_id').eq('active', true).eq('archived', false), 'Creator lesen'),
  ]);
  const activeIds = new Set((active.data ?? []).map(r => Number(r.om_account_id)));
  const { queue, unchecked, replied } = welcomeQueue(subs.filter(s => activeIds.has(Number(s.om_account_id))), checks, Date.now(), recheckHours, minAgeMs);
  // OnlyMonsters erlaubt 1 Chat-Abruf pro Sekunde und Creator; Zeitbudget unter dem Vercel-Limit halten.
  const deadline = Date.now() + budgetMs;
  const byAccount = new Map<number, WelcomeSub[]>();
  for (const s of queue) byAccount.set(s.om_account_id, [...(byAccount.get(s.om_account_id) ?? []), s]);

  let checked = 0;
  let restoredUnread = 0;
  const errors: string[] = [];
  await Promise.all([...byAccount.entries()].map(async ([accountId, list]) => {
    let next = 0, failedInRow = 0;
    const worker = async () => {
      for (let k = next++; k < list.length; k = next++) {
        const s = list[k];
        // Antwortet OnlyMonsters für diesen Creator nicht (z. B. kein Zugriff), scheitern auch die übrigen: nächster Lauf.
        if (Date.now() > deadline || failedInRow >= WELCOME_MAX_ERRORS) break;
        try {
          const messages = await getChatMessages(accountId, s.fan_id);
          const r = computeWelcomeStatus(s.subscribed_at, messages);
          const chat = computeChatState(messages);
          // Der Abruf hat den Chat auf OnlyFans als gelesen markiert: schrieb der Fan zuletzt, wieder auf ungelesen setzen,
          // damit die Nachricht in der Ungelesen-Liste der Chatter bleibt (Empfehlung der OnlyMonsters-Doku).
          if (chat.fanWroteLast) {
            await markChatUnread(accountId, s.fan_id).then(() => { restoredUnread++; },
              e => { errors.push(`Ungelesen ${accountId}/${s.fan_id}: ${(e as Error).message}`); });
          }
          await saveChatState(db, accountId, s.fan_id, chat);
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
            followups: r.followups,
            last_fan_msg_at: r.lastFanMsgAt,
            checked_at: new Date().toISOString(),
          }, { onConflict: 'om_account_id,fan_id' }), 'Welcome-Status speichern');
          checked++;
          failedInRow = 0;
        } catch (error) {
          failedInRow++;
          errors.push(`${accountId}/${s.fan_id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: WELCOME_WORKERS }, worker));
  }));
  return { checked, unchecked, postponed: queue.length - checked, restoredUnread, skippedReplied: replied, errors };
}

// Chatter-Kennzahlen je Kalendertag (APP_TIMEZONE); der laufende Tag wird bei jedem Sync überschrieben.
export async function syncChatterDays(db: Db, days: number) {
  const tz = process.env.APP_TIMEZONE || 'Europe/Berlin';
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    keys.push(dayKey(Date.now() - i * 86400_000, tz));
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


// Mass Messages und Priority-Kampagnen: Zahlen ändern sich noch Tage nach dem Versand, daher 45 Tage neu laden.
export async function syncMassMessages(db: Db, accounts: OmAccount[], days = 45) {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const errors: string[] = [];
  let saved = 0;
  await Promise.all(accounts.map(async account => {
    try {
      const [mass, priority] = await Promise.all([listMassMessages(account.id, since), listPriorityCampaigns(account.id)]);
      const now = new Date().toISOString();
      const rows = [
        ...mass.filter(m => m.id && m.status !== 'scheduled').map(m => ({
          om_account_id: account.id, kind: 'mass', id: String(m.id), name: null,
          text: m.message?.text ?? null, price_gross: num(m.message?.price_gross), status: m.status ?? null,
          created_at: m.created_at ?? null, created_by_id: m.created_by?.id != null ? String(m.created_by.id) : null,
          targeted: null, sent: num(m.stats?.sent_messages_count), viewed: num(m.stats?.viewed_messages_count), replied: null,
          purchased: num(m.stats?.purchased_messages_count), purchased_gross: num(m.stats?.purchased_amount_gross), synced_at: now,
        })),
        ...priority.filter(c => c.id && c.status !== 'scheduled').map(c => {
          const first = [...(c.messages ?? [])].sort((a, b) => (a.step ?? 0) - (b.step ?? 0))[0];
          return {
            om_account_id: account.id, kind: 'priority', id: String(c.id), name: c.name ?? null,
            text: first?.text ?? null, price_gross: num(first?.price_gross), status: c.status ?? null,
            created_at: c.created_at ?? null, created_by_id: c.created_by?.id != null ? String(c.created_by.id) : null,
            targeted: num(c.targeted_recipients_count), sent: num(c.stats?.sent_messages_count), viewed: null,
            replied: num(c.stats?.replied_messages_count), purchased: num(c.stats?.purchased_messages_count),
            purchased_gross: num(c.stats?.purchased_amount_gross), synced_at: now,
          };
        }),
      ];
      for (let i = 0; i < rows.length; i += 500) {
        await check(db.from('bt_mass_messages').upsert(rows.slice(i, i + 500), { onConflict: 'om_account_id,kind,id' }), 'Mass Messages speichern');
      }
      saved += rows.length;
    } catch (e) {
      errors.push(`Mass Messages ${account.username ?? account.id}: ${(e as Error).message}`);
    }
  }));
  return { saved, errors };
}

// Historie nachladen (Transaktionen und Abos), damit Fan-Ausgaben und „alter / neuer Sub“ stimmen.
// Pro Lauf und Creator ein Stück von `chunkDays` Tagen zurück, bis `maxDays` erreicht sind. Stand in bt_sync_state.
export const HISTORY_DAYS = 365;
export async function backfillHistory(db: Db, accounts: OmAccount[], deadline: number, chunkDays = 30, maxDays = HISTORY_DAYS) {
  const errors: string[] = [];
  const done: Record<string, string> = {};
  const limit = Date.now() - maxDays * 86400_000;
  // Creator parallel (Rate-Limit gilt pro Creator), je Creator so viele 30-Tage-Stücke, wie die Zeit erlaubt.
  await Promise.all(accounts.map(async account => {
    const key = `history:${account.id}`;
    try {
      const { data } = await db.from('bt_sync_state').select('value').eq('key', key).maybeSingle();
      let earliest = Date.parse((data?.value as { earliest?: string } | null)?.earliest ?? '') || Date.now() - 30 * 86400_000;
      while (earliest > limit && Date.now() < deadline) {
        const start = Math.max(limit, earliest - chunkDays * 86400_000);
        await syncAccountRange(db, account, new Date(start).toISOString(), new Date(earliest).toISOString());
        const value = { earliest: new Date(start).toISOString(), complete: start <= limit };
        await check(db.from('bt_sync_state').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' }), 'Stand speichern');
        done[account.username ?? String(account.id)] = value.earliest.slice(0, 10);
        earliest = start;
      }
    } catch (e) {
      errors.push(`Historie ${account.username ?? account.id}: ${(e as Error).message}`);
    }
  }));
  return { done, errors };
}

// Fans mit Chat-Aktivität (2 Tage) je Creator, für die Fan-Prioritätenliste.
export async function syncActiveFans(db: Db, accounts: OmAccount[]) {
  const errors: string[] = [];
  await Promise.all(accounts.map(async account => {
    try {
      const ids = await listActiveFans(account.id);
      await check(db.from('bt_sync_state').upsert({ key: `active_fans:${account.id}`, value: { at: new Date().toISOString(), fan_ids: ids.slice(0, 5000) }, updated_at: new Date().toISOString() }, { onConflict: 'key' }), 'Aktive Fans speichern');
    } catch (e) {
      errors.push(`Aktive Fans ${account.username ?? account.id}: ${(e as Error).message}`);
    }
  }));
  return errors;
}

/**
 * Chat-Stand der Fans mit Chat-Aktivität (2 Tage) auffrischen, damit „wartet“ und „letzter Chat“ auch ohne
 * Webhook stimmen. Reihenfolge: nie gelesene bzw. am längsten nicht gelesene zuerst, bei Gleichstand höhere Ausgaben.
 * Wie beim Welcome-Check: der Abruf markiert den Chat als gelesen, schrieb der Fan zuletzt, wird er wieder ungelesen.
 */
export async function refreshActiveChats(db: Db, accounts: OmAccount[], budgetMs: number, staleMin = 15) {
  const deadline = Date.now() + budgetMs;
  const errors: string[] = [];
  let checked = 0, restoredUnread = 0, open = 0;
  await Promise.all(accounts.map(async account => {
    try {
      const { data: st } = await db.from('bt_sync_state').select('value').eq('key', `active_fans:${account.id}`).maybeSingle();
      const ids = ((st?.value as { fan_ids?: string[] } | null)?.fan_ids ?? []).map(String);
      if (!ids.length) return;
      const state = new Map<string, number>();
      const spent = new Map<string, number>();
      for (let i = 0; i < ids.length; i += 200) {
        const part = ids.slice(i, i + 200);
        const [cs, fs] = await Promise.all([
          db.from('bt_chat_state').select('fan_id, updated_at').eq('om_account_id', account.id).in('fan_id', part),
          db.from('bt_fan_summary').select('fan_id, spent').eq('om_account_id', account.id).in('fan_id', part),
        ]);
        for (const r of (cs.data ?? []) as { fan_id: string; updated_at: string }[]) state.set(String(r.fan_id), Date.parse(r.updated_at));
        for (const r of (fs.data ?? []) as { fan_id: string; spent: number }[]) spent.set(String(r.fan_id), Number(r.spent) || 0);
      }
      const todo = pickChatsToRefresh(ids, state, spent, Date.now(), staleMin);
      for (const fanId of todo) {
        if (Date.now() > deadline) { open++; continue; }
        try {
          const messages = await getChatMessages(account.id, fanId, 30);
          const chat = computeChatState(messages);
          if (chat.fanWroteLast) {
            await markChatUnread(account.id, fanId).then(() => { restoredUnread++; },
              e => { errors.push(`Ungelesen ${account.id}/${fanId}: ${(e as Error).message}`); });
          }
          await saveChatState(db, account.id, fanId, chat);
          checked++;
        } catch (e) {
          errors.push(`Chat ${account.id}/${fanId}: ${(e as Error).message}`);
          if (errors.length > 20) return;
        }
      }
    } catch (e) {
      errors.push(`Aktive Chats ${account.username ?? account.id}: ${(e as Error).message}`);
    }
  }));
  return { checked, restoredUnread, open, errors };
}

// Notes-Prüfung: neue Subs der letzten 7 Tage, die geantwortet haben (mit ihnen wird gechattet), höchstens alle 6 Stunden.
export async function checkNewSubNotes(db: Db, deadline: number) {
  const fields = parseNotesTemplate(await loadSetting(db, 'notes_template'));
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();
  const freshSince = new Date(Date.now() - 6 * 3600_000).toISOString();
  type Key = { om_account_id: number; fan_id: string };
  const [replied, checks] = await Promise.all([
    selectAll<Key>(() => db.from('bt_welcome_status').select('om_account_id, fan_id').eq('status', 'replied').gte('subscribed_at', since), ['om_account_id', 'fan_id']),
    selectAll<Key>(() => db.from('bt_fan_notes_check').select('om_account_id, fan_id').gte('checked_at', freshSince), ['om_account_id', 'fan_id']),
  ]);
  const fresh = new Set(checks.map(c => `${c.om_account_id}:${c.fan_id}`));
  const todo = replied.filter(r => !fresh.has(`${r.om_account_id}:${r.fan_id}`));
  let checked = 0;
  const errors: string[] = [];
  const byAccount = new Map<number, typeof todo>();
  for (const r of todo) byAccount.set(r.om_account_id, [...(byAccount.get(r.om_account_id) ?? []), r]);
  await Promise.all([...byAccount.entries()].map(async ([accountId, list]) => {
    for (const r of list) {
      if (Date.now() > deadline) return;
      try {
        await new Promise(res => setTimeout(res, 350));
        const notes = await getFanNotes(accountId, r.fan_id);
        await saveOmNotes(db, accountId, r.fan_id, notes);
        const result = checkNotes(notes, fields);
        await check(db.from('bt_fan_notes_check').upsert({
          om_account_id: accountId, fan_id: r.fan_id, filled: result.filled, missing: result.missing, note_count: notes.length,
          checked_at: new Date().toISOString(),
        }, { onConflict: 'om_account_id,fan_id' }), 'Notes-Prüfung speichern');
        checked++;
      } catch (e) {
        errors.push(`Notes ${accountId}/${r.fan_id}: ${(e as Error).message}`);
        if (errors.length > 20) return;
      }
    }
  }));
  return { checked, open: todo.length - checked, errors };
}

type Defer = (task: () => Promise<void>) => void;

// defer: langsame Teile (Welcome-Kampagnen, Chat-Prüfung mit 1 Abruf/Sekunde) laufen nach der Antwort weiter,
// damit "Jetzt aktualisieren" nach wenigen Sekunden fertig ist.
export async function runSync(kind: 'cron' | 'manual', days: number, defer?: Defer) {
  const db = createAdminClient();
  // Nach fehlgeschlagenen Läufen weiter zurückgehen, damit keine Tage fehlen.
  const { data: good } = await db.from('bt_sync_runs').select('started_at').in('status', ['success', 'partial'])
    .order('started_at', { ascending: false }).limit(1).maybeSingle();
  const span = catchUpDays(days, good?.started_at as string | undefined);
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
    const creators = await syncCreators(db);
    accounts = creators.accounts;
    errors.push(...creators.errors);
    detail.creators = accounts.length;
    detail.days = span;
    if (creators.rekeyed.length) detail.rekeyed = creators.rekeyed;
    const end = new Date().toISOString();
    const start = Date.now() - span * 86400_000;
    const perAccount: Record<string, unknown> = {};
    const { count } = await db.from('bt_chatter_daily').select('day', { count: 'exact', head: true });
    // Rate-Limit gilt pro Creator: Creator parallel abfragen, Chatter-Kennzahlen gleichzeitig.
    await Promise.all([
      syncMembers(db).then(n => { detail.members = n; }, e => { errors.push(`Mitarbeiter: ${(e as Error).message}`); }),
      ...accounts.map(account => syncAccountRange(db, account, rangeStart(start, creators.resumeFrom.get(account.id)), end)
        .then(r => { perAccount[account.username ?? String(account.id)] = r; }, e => { errors.push(`${account.username ?? account.id}: ${(e as Error).message}`); })),
      // täglicher Cron und der erste Lauf holen 30 Tage nach, der Button nur die letzten Tage
      syncChatterDays(db, kind === 'cron' || !count ? 30 : span)
        .then(n => { detail.chatterRows = n; }, e => { errors.push(`Chatter: ${(e as Error).message}`); }),
    ]);
    detail.accounts = perAccount;
  } catch (e) {
    errors.push((e as Error).message);
    if (run) await db.from('bt_sync_runs').update({ finished_at: new Date().toISOString(), status: 'failed', detail: { ...detail, errors } }).eq('id', run.id);
    throw e;
  }

  // Läuft schon ein anderer Abgleich, reicht hier der schnelle Teil: Zwei langsame Teile gleichzeitig überschreiten das OnlyMonsters-Limit.
  if (kind === 'manual' && run) {
    const { data: other } = await db.from('bt_sync_runs').select('id').eq('status', 'running').lt('id', run.id)
      .gte('started_at', new Date(Date.now() - 5 * 60_000).toISOString()).limit(1);
    if (other?.length) {
      detail.slowPartSkipped = true;
      return { status: await finish(), background: true, ...detail, errors };
    }
  }

  const slow = async () => {
    // Vercel beendet die Funktion nach 300 s: alles hier muss vorher fertig sein.
    const deadline = Date.now() + 270_000;
    try {
      const [campaigns, mass, active] = await Promise.all([snapshotAutoMessages(db, accounts), syncMassMessages(db, accounts), syncActiveFans(db, accounts)]);
      detail.welcomeCampaigns = campaigns.saved;
      detail.massMessages = mass.saved;
      errors.push(...campaigns.errors, ...mass.errors, ...active);
      const welcome = await refreshWelcomeStatus(db, Math.min(140_000, deadline - Date.now() - 120_000));
      detail.welcome = { checked: welcome.checked, unchecked: welcome.unchecked, postponed: welcome.postponed, restoredUnread: welcome.restoredUnread, skippedReplied: welcome.skippedReplied };
      errors.push(...welcome.errors.slice(0, 20));
      const chats = await refreshActiveChats(db, accounts, Math.min(45_000, deadline - Date.now() - 75_000));
      detail.activeChats = { checked: chats.checked, open: chats.open, restoredUnread: chats.restoredUnread };
      errors.push(...chats.errors.slice(0, 10));
      const fanChats = await backfillFanChats(db, accounts, Math.min(deadline - 70_000, Date.now() + 90_000));
      detail.fanChats = { checked: fanChats.checked, open: fanChats.open, restoredUnread: fanChats.restoredUnread };
      errors.push(...fanChats.errors.slice(0, 10));
      const notes = await checkNewSubNotes(db, Math.min(deadline - 40_000, Date.now() + 40_000));
      detail.notes = { checked: notes.checked, open: notes.open };
      errors.push(...notes.errors.slice(0, 10));
      // Notizen der Käufer ab notes_min_spend prüfen (Top Spenders, To-do „Notes“).
      const spenderNotes = await checkSpenderNotes(db, Math.min(deadline - 38_000, Date.now() + 30_000));
      detail.spenderNotes = { checked: spenderNotes.checked, open: spenderNotes.open };
      errors.push(...spenderNotes.errors.slice(0, 10));
      // OM-Fan-Notizen (auch aus OM AI Notes per „Save to fan notes“) in bt_fan_notes sammeln.
      const collected = await collectOmNotes(db, Math.min(deadline - 35_000, Date.now() + 25_000));
      detail.notesCollected = { checked: collected.checked, saved: collected.saved, open: collected.open };
      errors.push(...collected.errors.slice(0, 10));
      const history = await backfillHistory(db, accounts, deadline - 30_000);
      detail.history = history.done;
      errors.push(...history.errors);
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

const SALES_KEY = 'sales:quick';

/**
 * Schneller Abgleich der Käufe der letzten Stunden (Top Spenders „heute“): nur Abos und Transaktionen,
 * höchstens alle `minEveryMin` Minuten. Liefert den Zeitpunkt des letzten Abgleichs.
 */
export async function syncRecentSales(db: Db, hours = 26, minEveryMin = 10) {
  const { data } = await db.from('bt_sync_state').select('value').eq('key', SALES_KEY).maybeSingle();
  const last = Date.parse((data?.value as { at?: string } | null)?.at ?? '');
  if (Number.isFinite(last) && Date.now() - last < minEveryMin * 60_000) return { skipped: true, errors: [] as string[] };
  const at = new Date().toISOString();
  // Zuerst den Zeitstempel setzen: gleichzeitige Seitenaufrufe starten keinen zweiten Abgleich.
  await db.from('bt_sync_state').upsert({ key: SALES_KEY, value: { at }, updated_at: at }, { onConflict: 'key' });
  const { accounts, resumeFrom, errors } = await syncCreators(db);
  const start = Date.now() - hours * 3600_000;
  await Promise.all(accounts.map(a => syncAccountRange(db, a, rangeStart(start, resumeFrom.get(a.id)), at).catch(e => { errors.push(`${a.username ?? a.id}: ${(e as Error).message}`); })));
  return { skipped: false, errors };
}

/** Wann Käufe zuletzt abgeglichen wurden (schneller Abgleich oder voller Sync). */
export async function salesSyncedAt(db: Db) {
  const [quick, run] = await Promise.all([
    db.from('bt_sync_state').select('value').eq('key', SALES_KEY).maybeSingle(),
    db.from('bt_sync_runs').select('started_at').neq('status', 'failed').order('started_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const times = [(quick.data?.value as { at?: string } | null)?.at, run.data?.started_at as string | undefined]
    .filter((x): x is string => !!x && Number.isFinite(Date.parse(x)));
  return times.sort().at(-1) ?? null;
}

/** Cron: nur Welcome-Status, damit alle neuen Subs geprüft werden. Stand in bt_sync_state (welcome:last). */
export async function syncWelcome(budgetMs: number) {
  const db = createAdminClient();
  const at = new Date().toISOString();
  const result = await refreshWelcomeStatus(db, budgetMs, 3 * 3600_000);
  const value = { at, ...result, errors: result.errors.slice(0, 20), errorCount: result.errors.length };
  await check(db.from('bt_sync_state').upsert({ key: 'welcome:last', value, updated_at: new Date().toISOString() }, { onConflict: 'key' }), 'Stand speichern');
  return value;
}
