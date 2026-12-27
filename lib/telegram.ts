import 'server-only';
import type { createAdminClient } from '@/lib/supabase/server';
import { creatorLabel, loadCreators, selectAll } from '@/lib/data';
import { fanAlerts, type Alert, type ChatStateRow } from '@/lib/insights';
import { fanLabel, loadFanNames, loadSpent, loadTargets } from '@/lib/settings-data';
import { editMessage, sendMessage, telegram, telegramToken, TelegramError, type BotInfo } from '@/lib/telegram-api';
import {
  answeredText, doneKeyboard, doneText, escapeHtml, fanEvent, handledFilter, HELP, MAX_PER_MINUTE, newSubText, parseCallback, parseCommand,
  purchaseText, undoKeyboard, validConnectCode, waitingText, type TelegramKind,
} from '@/lib/telegram-bot';

type Db = ReturnType<typeof createAdminClient>;
type Chat = { chat_id: number; kinds: string[]; connected_at: string };
type FanKey = { om_account_id: number; fan_id: string };
type AlertRow = FanKey & { id: string; chat_id: number; kind: TelegramKind; since: string; body: string; status: string; message_id: number | null };
const keyOf = (x: FanKey) => `${x.om_account_id}:${x.fan_id}`;
const nowIso = () => new Date().toISOString();

const SWEEP_KEY = 'telegram:sweep';
/** Wird bei jedem chat.message-Webhook gesetzt: Nur wenn Chats live ankommen, wissen wir, dass ein Fan wirklich noch wartet. */
export const CHAT_LIVE_KEY = 'webhook:chat';
const CHAT_LIVE_HOURS = 2;
const WAIT_MAX_HOURS = 12;

async function stateAt(db: Db, key: string) {
  const { data } = await db.from('bt_sync_state').select('value').eq('key', key).maybeSingle();
  return Date.parse((data?.value as { at?: string } | null)?.at ?? '') || 0;
}
export const markState = (db: Db, key: string) =>
  db.from('bt_sync_state').upsert({ key, value: { at: nowIso() }, updated_at: nowIso() }, { onConflict: 'key' });

async function activeChats(db: Db, kind?: TelegramKind): Promise<Chat[]> {
  const { data, error } = await db.from('bt_telegram_chats').select('chat_id, kinds, connected_at').eq('active', true);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Chat[]).filter(c => !kind || c.kinds.includes(kind));
}

type NewAlert = Omit<AlertRow, 'id' | 'status' | 'message_id'> & { dedupe_key: string };
/** Gleiche Meldung für denselben Chat wird ignoriert, auch wenn zwei Aufrufe gleichzeitig laufen. */
async function enqueue(db: Db, rows: NewAlert[]) {
  if (!rows.length) return;
  const { error } = await db.from('bt_telegram_alerts').upsert(rows, { onConflict: 'chat_id,dedupe_key', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

/** Schickt wartende Meldungen, je Chat höchstens MAX_PER_MINUTE pro Minute. Der Rest geht beim nächsten Aufruf raus. */
async function flush(db: Db) {
  await db.from('bt_telegram_alerts').update({ status: 'expired' }).eq('status', 'queued').lt('created_at', new Date(Date.now() - 3600_000).toISOString());
  for (const chat of await activeChats(db)) {
    const { count } = await db.from('bt_telegram_alerts').select('id', { count: 'exact', head: true })
      .eq('chat_id', chat.chat_id).gte('sent_at', new Date(Date.now() - 60_000).toISOString());
    const budget = MAX_PER_MINUTE - (count ?? 0);
    if (budget <= 0) continue;
    const { data } = await db.from('bt_telegram_alerts').select('*').eq('chat_id', chat.chat_id).eq('status', 'queued').order('created_at').limit(budget);
    for (const row of (data ?? []) as AlertRow[]) {
      // Erst reservieren, dann senden: Läuft ein zweiter Aufruf parallel, bekommt nur einer die Zeile.
      const { data: claimed } = await db.from('bt_telegram_alerts').update({ status: 'sending' }).eq('id', row.id).eq('status', 'queued').select('id');
      if (!claimed?.length) continue;
      try {
        const sent = await sendMessage(chat.chat_id, row.body, row.kind === 'waiting' ? { reply_markup: doneKeyboard(row.id) } : {});
        await db.from('bt_telegram_alerts').update({ status: 'sent', message_id: sent.message_id, sent_at: nowIso() }).eq('id', row.id);
      } catch (e) {
        const limited = e instanceof TelegramError && e.code === 429;
        await db.from('bt_telegram_alerts').update({ status: limited ? 'queued' : 'failed', error: (e as Error).message }).eq('id', row.id);
        if (limited) break;
      }
    }
  }
}

async function describe(db: Db, fans: FanKey[]) {
  const [creators, names, spent] = await Promise.all([loadCreators(db), loadFanNames(db, fans), loadSpent(db, fans)]);
  const byId = new Map(creators.map(c => [c.om_account_id, c]));
  return {
    visible: (id: number) => byId.has(id),
    of: (f: FanKey) => ({ fan: fanLabel(names.get(keyOf(f)), f.fan_id), creator: creatorLabel(byId.get(f.om_account_id)), spent: spent.get(keyOf(f)) ?? null }),
  };
}

/** Fans, die gerade auf eine Antwort warten (gleiche Regel wie Alerts); null, solange keine Chats live ankommen. */
async function waitingFans(db: Db, now: number): Promise<Alert[] | null> {
  if (now - await stateAt(db, CHAT_LIVE_KEY) > CHAT_LIVE_HOURS * 3600_000) return null;
  const since = new Date(now - WAIT_MAX_HOURS * 3600_000).toISOString();
  const [targets, chats, done] = await Promise.all([
    loadTargets(db),
    selectAll<ChatStateRow>((a, b) => db.from('bt_chat_state').select('om_account_id, fan_id, last_fan_msg_at, last_our_msg_at, last_ppv_sent_at, last_ppv_price')
      .gte('last_fan_msg_at', since).order('om_account_id').order('fan_id').range(a, b)),
    db.from('bt_telegram_alerts').select('om_account_id, fan_id, since').eq('status', 'done').gte('since', since),
  ]);
  const handled = handledFilter(done.data ?? []);
  return fanAlerts(chats, targets, now, WAIT_MAX_HOURS).filter(a => !handled(a));
}

const waitingBody = (a: Alert, d: Awaited<ReturnType<typeof describe>>) =>
  waitingText({ ...d.of(a), minutes: a.minutes, afterPpv: a.kind === 'ppv_waiting', price: a.extra?.price ? Number(a.extra.price) : null });

/** Gesendete Meldungen abhaken, wenn inzwischen in OnlyMonsters geantwortet wurde. */
async function closeAnswered(db: Db) {
  const { data } = await db.from('bt_telegram_alerts').select('*').eq('status', 'sent').eq('kind', 'waiting')
    .gte('created_at', new Date(Date.now() - 24 * 3600_000).toISOString()).order('created_at').limit(200);
  const open = (data ?? []) as AlertRow[];
  if (!open.length) return;
  const { data: chats } = await db.from('bt_chat_state').select('om_account_id, fan_id, last_our_msg_at').in('fan_id', [...new Set(open.map(o => o.fan_id))]);
  const ours = new Map((chats ?? []).map(c => [keyOf(c), Date.parse(c.last_our_msg_at ?? '') || 0]));
  for (const row of open.filter(o => (ours.get(keyOf(o)) ?? 0) > Date.parse(o.since)).slice(0, 10)) {
    const { data: changed } = await db.from('bt_telegram_alerts').update({ status: 'answered', done_at: nowIso() }).eq('id', row.id).eq('status', 'sent').select('id');
    if (changed?.length && row.message_id) await editMessage(row.chat_id, row.message_id, answeredText(row.body)).catch(() => undefined);
  }
}

/** Wartende Fans melden und beantwortete abhaken. Läuft nach jedem OM-Webhook, höchstens einmal pro Minute, und stündlich per Cron. */
export async function telegramSweep(db: Db) {
  if (!telegramToken()) return;
  if (Date.now() - await stateAt(db, SWEEP_KEY) >= 60_000) {
    const chats = await activeChats(db);
    if (!chats.length) return;
    await markState(db, SWEEP_KEY);
    await closeAnswered(db);
    const targets = chats.filter(c => c.kinds.includes('waiting'));
    const waiting = targets.length ? await waitingFans(db, Date.now()) ?? [] : [];
    // Nur was nach dem Verbinden passiert, damit eine neue Gruppe nicht mit alten Fällen startet.
    const due = targets.flatMap(c => waiting.filter(a => Date.parse(a.since) >= Date.parse(c.connected_at)).map(a => ({ c, a })));
    if (due.length) {
      const d = await describe(db, due.map(x => x.a));
      await enqueue(db, due.filter(x => d.visible(x.a.om_account_id)).map(({ c, a }) => ({
        chat_id: c.chat_id, dedupe_key: `wait:${keyOf(a)}:${Date.parse(a.since)}`, kind: 'waiting' as const,
        om_account_id: a.om_account_id, fan_id: a.fan_id, since: a.since, body: waitingBody(a, d),
      })));
    }
  }
  await flush(db);
}

/** Kauf, Trinkgeld oder neuer Sub aus dem OM-Webhook. */
export async function telegramFanEvent(db: Db, type: string, payload: Record<string, unknown>, accountId: number) {
  if (!telegramToken()) return;
  const e = fanEvent(type, payload, accountId, nowIso());
  if (!e) return;
  const chats = await activeChats(db, e.kind);
  if (!chats.length) return;
  const fan = { om_account_id: accountId, fan_id: e.fanId };
  const d = await describe(db, [fan]);
  if (!d.visible(accountId)) return;
  const body = e.kind === 'purchase' ? purchaseText({ ...d.of(fan), amount: e.amount, tip: e.tip }) : newSubText(d.of(fan));
  await enqueue(db, chats.map(c => ({ ...fan, chat_id: c.chat_id, dedupe_key: e.dedupe, kind: e.kind, since: e.at, body })));
}

// ---------- Nachrichten an den Bot ----------
type TgUser = { first_name?: string; last_name?: string; username?: string };
type TgChat = { id: number; type: string; title?: string; first_name?: string };
type TgMessage = { message_id: number; chat: TgChat; from?: TgUser; text?: string; reply_to_message?: { message_id: number }; migrate_to_chat_id?: number };
export type TgUpdate = {
  message?: TgMessage;
  callback_query?: { id: string; from: TgUser; data?: string; message?: { message_id: number; chat: TgChat } };
  my_chat_member?: { chat: TgChat; new_chat_member?: { status?: string } };
};
const personName = (u: TgUser | undefined) => [u?.first_name, u?.last_name].filter(Boolean).join(' ').slice(0, 80) || (u?.username ? `@${u.username}` : 'Someone');

export async function handleTelegramUpdate(db: Db, update: TgUpdate) {
  if (update.callback_query) return handleButton(db, update.callback_query);
  if (update.my_chat_member) {
    const { chat, new_chat_member: m } = update.my_chat_member;
    if (m?.status === 'left' || m?.status === 'kicked') await db.from('bt_telegram_chats').update({ active: false, updated_at: nowIso() }).eq('chat_id', chat.id);
    return;
  }
  const msg = update.message;
  if (!msg) return;
  // Gruppe wurde zur Supergruppe: gleiche Gruppe, neue ID.
  if (msg.migrate_to_chat_id) {
    await db.from('bt_telegram_chats').update({ chat_id: msg.migrate_to_chat_id, updated_at: nowIso() }).eq('chat_id', msg.chat.id);
    return;
  }
  const cmd = parseCommand(msg.text);
  if (!cmd) return;
  const chatId = msg.chat.id;
  const reply = (text: string) => sendMessage(chatId, text, { reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } });

  if (cmd.name === 'connect') {
    if (!validConnectCode(telegramToken()!, cmd.args, Date.now())) return reply('This code is wrong or expired. Copy the current one from the tool: Settings → Telegram bot.');
    const now = nowIso();
    // kinds nicht mitschicken: Eine Gruppe, die neu verbunden wird, behält ihre Auswahl.
    const { error } = await db.from('bt_telegram_chats').upsert({
      chat_id: chatId, title: msg.chat.title ?? msg.chat.first_name ?? '', active: true, connected_by: personName(msg.from), connected_at: now, updated_at: now,
    }, { onConflict: 'chat_id' });
    return reply(error ? 'Could not connect, please try again.' : `✅ Connected. Alerts will arrive here.\n\n${HELP}`);
  }

  // Alles andere nur in verbundenen Chats: Fan-Daten gehen nie an Fremde.
  if (!(await activeChats(db)).some(c => c.chat_id === chatId)) {
    if (['start', 'help', 'open', 'note'].includes(cmd.name)) await reply('This chat is not connected yet. An admin finds the code in the tool: Settings → Telegram bot.');
    return;
  }
  if (cmd.name === 'start' || cmd.name === 'help') return reply(HELP);
  if (cmd.name === 'open') {
    const waiting = await waitingFans(db, Date.now());
    if (!waiting) return reply('No live chat data from OnlyMonsters right now, so I cannot tell who is waiting.');
    const d = await describe(db, waiting);
    const list = waiting.filter(a => d.visible(a.om_account_id));
    if (!list.length) return reply('Nobody is waiting. 🎉');
    const lines = list.slice(0, 10).map(a => { const x = d.of(a); return `• <b>${escapeHtml(x.fan)}</b> · ${escapeHtml(x.creator)} · ${a.minutes} min`; });
    return reply(`<b>${list.length} waiting</b>\n${lines.join('\n')}${list.length > 10 ? `\n… and ${list.length - 10} more on the Alerts page` : ''}`);
  }
  if (cmd.name === 'note') {
    const { data: alert } = msg.reply_to_message
      ? await db.from('bt_telegram_alerts').select('om_account_id, fan_id').eq('chat_id', chatId).eq('message_id', msg.reply_to_message.message_id).maybeSingle()
      : { data: null };
    if (!alert) return reply('Reply to an alert with /note your text, so I know which fan you mean.');
    if (!cmd.args) return reply('The note is empty. Write /note your text.');
    const now = nowIso();
    const { error } = await db.from('bt_fan_notes').insert({
      om_account_id: alert.om_account_id, fan_id: alert.fan_id, source: 'manual', title: null, note: cmd.args.slice(0, 4000), pinned: false,
      created_by: `${personName(msg.from)} (Telegram)`, created_at: now, updated_at: now, collected_at: now,
    });
    return reply(error ? 'Could not save the note, please try again.' : '📝 Note saved in the tool.');
  }
}

async function handleButton(db: Db, q: NonNullable<TgUpdate['callback_query']>) {
  const answer = (text: string) => telegram('answerCallbackQuery', { callback_query_id: q.id, text }).catch(() => undefined);
  const action = parseCallback(q.data);
  const chatId = q.message?.chat.id;
  if (!action || !chatId || !(await activeChats(db)).some(c => c.chat_id === chatId)) return answer('Not available');
  const done = action.action === 'done';
  const by = personName(q.from);
  const { data } = await db.from('bt_telegram_alerts')
    .update(done ? { status: 'done', done_by: by, done_at: nowIso() } : { status: 'sent', done_by: null, done_at: null })
    .eq('id', action.id).eq('chat_id', chatId).eq('status', done ? 'sent' : 'done').select('*');
  const row = data?.[0] as AlertRow | undefined;
  if (!row) return answer('Already updated');
  await answer(done ? 'Marked as done' : 'Reopened');
  await editMessage(chatId, q.message!.message_id, done ? doneText(row.body, by) : row.body, done ? undoKeyboard(row.id) : doneKeyboard(row.id));
}

// ---------- Einrichtung (Settings) ----------
const COMMANDS = [
  { command: 'open', description: 'Fans waiting for a reply' },
  { command: 'note', description: 'Reply to an alert: save a fan note' },
  { command: 'help', description: 'What this bot can do' },
];

export async function registerWebhook(origin: string, secret: string) {
  await telegram('setWebhook', { url: `${origin}/api/webhooks/telegram`, secret_token: secret, allowed_updates: ['message', 'callback_query', 'my_chat_member'] });
  await telegram('setMyCommands', { commands: COMMANDS });
  return telegram<BotInfo>('getMe');
}
