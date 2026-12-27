// Telegram-Bot: reine Logik ohne Netz und Datenbank (Codes, Befehle, Texte), damit sie getestet werden kann.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const TELEGRAM_KINDS = ['waiting', 'purchase', 'new_sub'] as const;
export type TelegramKind = typeof TELEGRAM_KINDS[number];
/** Neue Subs sind aus, bis ein Admin sie einschaltet: rund 150 am Tag würden die Gruppe fluten. */
export const DEFAULT_KINDS: TelegramKind[] = ['waiting', 'purchase'];
export const parseKinds = (values: unknown[]): TelegramKind[] => TELEGRAM_KINDS.filter(k => values.includes(k));

/** Telegram erlaubt Bots 20 Nachrichten pro Minute und Gruppe; etwas Luft für Antworten auf Befehle. */
export const MAX_PER_MINUTE = 15;

const HALF_HOUR = 30 * 60_000;
const hmac = (token: string, text: string) => createHmac('sha256', token).update(text).digest('hex');
const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Geheimer Header für den Telegram-Webhook, aus dem Token abgeleitet: Tan muss nur einen Wert eintragen. */
export const webhookSecret = (token: string) => hmac(token, 'bt-telegram-webhook');
export const validWebhookSecret = (token: string, given: string | null) => !!given && same(given, webhookSecret(token));

const codeAt = (token: string, slot: number) => hmac(token, `bt-telegram-connect:${slot}`).slice(0, 10).toUpperCase();
/** Code für „/connect“: wechselt alle 30 Minuten, der vorige gilt noch (also 30 bis 60 Minuten gültig). */
export const connectCode = (token: string, now: number) => codeAt(token, Math.floor(now / HALF_HOUR));
export const validConnectCode = (token: string, given: string, now: number) => {
  const slot = Math.floor(now / HALF_HOUR);
  return [slot, slot - 1].some(s => same(given.trim().toUpperCase(), codeAt(token, s)));
};

/** „/note@SafariBot Text“ → { name: 'note', args: 'Text' }. Befehle an andere Bots und normaler Text: null. */
export function parseCommand(text: string | undefined, botUsername?: string | null) {
  const m = /^\/([a-z_]+)(?:@(\w+))?(?:\s+([\s\S]*))?$/i.exec((text ?? '').trim());
  if (!m) return null;
  if (m[2] && botUsername && m[2].toLowerCase() !== botUsername.toLowerCase()) return null;
  return { name: m[1].toLowerCase(), args: (m[3] ?? '').trim() };
}

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const usd = (n: number) => `$${n.toFixed(2).replace(/\.00$/, '')}`;

export type AlertText = { fan: string; creator: string; spent: number | null };
const who = (a: AlertText) => `<b>${escapeHtml(a.fan)}</b> · ${escapeHtml(a.creator)}`;
// Ausgaben unbekannt = Zeile weglassen, nie als $0 zeigen.
const spentLine = (a: AlertText) => (a.spent === null ? '' : `\nSpent so far: ${usd(a.spent)}`);

export const waitingText = (a: AlertText & { minutes: number; afterPpv: boolean; price?: number | null }) =>
  `⏰ ${who(a)}\n${a.afterPpv ? `Replied after your PPV${a.price ? ` (${usd(a.price)})` : ''}, waiting` : 'Waiting for a reply'} for ${a.minutes} min${spentLine(a)}`;
export const purchaseText = (a: AlertText & { amount: number | null; tip: boolean }) =>
  `💰 ${who(a)}\n${a.tip ? 'Tip' : 'PPV bought'}${a.amount === null ? '' : `: ${usd(a.amount)}`}`;
export const newSubText = (a: AlertText) => `🆕 ${who(a)}\nNew subscriber`;

export const doneText = (body: string, by: string) => `${body}\n\n✅ Done by ${escapeHtml(by)}`;
export const answeredText = (body: string) => `${body}\n\n✅ Answered in OnlyMonsters`;

type Button = { text: string; callback_data: string };
export const doneKeyboard = (id: string): { inline_keyboard: Button[][] } => ({ inline_keyboard: [[{ text: '✅ Done', callback_data: `done:${id}` }]] });
export const undoKeyboard = (id: string): { inline_keyboard: Button[][] } => ({ inline_keyboard: [[{ text: '↩️ Undo', callback_data: `undo:${id}` }]] });
export function parseCallback(data: string | undefined) {
  const m = /^(done|undo):([0-9a-f-]{36})$/.exec(data ?? '');
  return m ? { action: m[1] as 'done' | 'undo', id: m[2] } : null;
}

export const HELP = [
  '<b>Safari bot</b>',
  '/open – fans waiting for a reply right now',
  '/note your text – send it as a reply to an alert, it is saved as a fan note in the tool',
  '/help – this list',
  '',
  'Tap ✅ Done under an alert to clear it here and on the Alerts page.',
].join('\n');

type Payload = Record<string, unknown> & { fan_id?: string | number };
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
export type FanEvent = { kind: 'purchase' | 'new_sub'; fanId: string; dedupe: string; at: string; amount: number | null; tip: boolean };

/**
 * OnlyMonsters-Webhook → Meldung. Schlüssel laut OM-Doku: purchase_id, sonst Inhalt + Fan (auf OnlyFans ist purchase_id immer null);
 * tip_id; bei neuen Subs der Fan. Beträge kommen in Dollar.
 */
export function fanEvent(type: string, p: Payload, accountId: number, now: string): FanEvent | null {
  const fanId = p.fan_id === undefined || p.fan_id === null ? '' : String(p.fan_id);
  if (!fanId) return null;
  if (type === 'fans.ppv.purchased') return {
    kind: 'purchase', fanId, at: str(p.purchased_at) ?? now, amount: num(p.price_gross), tip: false,
    dedupe: str(p.purchase_id) ? `ppv:${p.purchase_id}` : `ppv:${accountId}:${p.content_type ?? ''}:${p.content_id ?? ''}:${fanId}`,
  };
  if (type === 'fans.tip.received') return {
    kind: 'purchase', fanId, at: str(p.tipped_at) ?? now, amount: num(p.amount_gross), tip: true,
    dedupe: `tip:${str(p.tip_id) ?? `${accountId}:${fanId}:${p.tipped_at ?? now}`}`,
  };
  if (type === 'fans.subscription.new_subscriber') return { kind: 'new_sub', fanId, at: now, amount: null, tip: false, dedupe: `sub:${accountId}:${fanId}` };
  return null;
}

type Handled = { om_account_id: number; fan_id: string; since: string };
/** Als erledigt markierte Fan-Nachrichten. Schreibt der Fan danach erneut, ist es eine neue Nachricht und zählt wieder. */
export function handledFilter(rows: Handled[]) {
  const set = new Set(rows.map(r => `${r.om_account_id}:${r.fan_id}:${Date.parse(r.since)}`));
  return (a: Handled) => set.has(`${a.om_account_id}:${a.fan_id}:${Date.parse(a.since)}`);
}
