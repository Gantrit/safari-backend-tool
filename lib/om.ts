// Schlanker, nur serverseitiger Client für die OnlyMonsters-API.
// Pfade und Pflichtparameter wurden am 03.12.2026 live (lesend) geprüft.
import 'server-only';
import type { OmMessage } from './welcome';

const BASE_URL = process.env.ONLYMONSTER_API_BASE_URL || 'https://omapi.onlymonster.ai';

export type OmAccount = {
  id: number;
  platform: string;
  platform_account_id: number | string;
  username?: string | null;
  name?: string | null;
  avatar?: string | null;
};
export type OmSubscription = {
  fan?: { id?: string | number } | null;
  price_gross?: number | null;
  regular_price_gross?: number | null;
  action?: string | null;
  type?: string | null;
  subscribed_at?: string | null;
  expires_at?: string | null;
};
export type OmTransaction = {
  id: string;
  amount?: number | null;
  fan?: { id?: string | number } | null;
  type?: string | null;
  status?: string | null;
  timestamp?: string | null;
};
export type OmMember = { id: number; name?: string | null; customName?: string | null };

function apiKey() {
  const value = process.env.ONLYMONSTER_API_KEY;
  if (!value) throw new Error('ONLYMONSTER_API_KEY ist nicht gesetzt');
  return value;
}

export class OmError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Ohne Antwort nach dieser Zeit gilt ein Aufruf als gescheitert; sonst hinge ein Abgleich bis zum Vercel-Limit. */
const TIMEOUT_MS = 30_000;

async function omGet<T>(path: string, query: Record<string, string | number | undefined> = {}, attempt = 0): Promise<T> {
  const url = new URL(path, BASE_URL);
  for (const [name, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(name, String(value));
  const response = await fetch(url, { headers: { 'x-om-auth-token': apiKey(), Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status === 429 && attempt < 5) {
    const retryAfter = Number(response.headers.get('retry-after')) || 2 ** attempt;
    await sleep(retryAfter * 1000 + 250);
    return omGet<T>(path, query, attempt + 1);
  }
  if (!response.ok) throw new OmError(response.status, `OnlyMonsters HTTP ${response.status} für ${url.pathname}`);
  return response.json() as Promise<T>;
}

// Einige Endpunkte erlauben nur 1 Anfrage pro Sekunde und Creator-Account.
const lastCall = new Map<string, number>();
async function perAccount<T>(key: string, fn: () => Promise<T>) {
  // Platz sofort reservieren, damit auch gleichzeitige Aufrufer den Abstand einhalten.
  const at = Math.max(Date.now(), (lastCall.get(key) ?? 0) + 1050);
  lastCall.set(key, at);
  if (at > Date.now()) await sleep(at - Date.now());
  return fn();
}

function platformPath(account: Pick<OmAccount, 'platform' | 'platform_account_id'>, resource: string) {
  return `/api/v0/platforms/${encodeURIComponent(account.platform.toLowerCase())}/accounts/${encodeURIComponent(String(account.platform_account_id))}/${resource}`;
}

async function cursorPages<T>(path: string, query: Record<string, string | number | undefined>, maxPages = 50) {
  const items: T[] = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  for (let page = 0; page < maxPages; page++) {
    const data = await omGet<{ items?: T[]; cursor?: string | null }>(path, { ...query, limit: 1000, cursor });
    items.push(...(data.items ?? []));
    if (!data.cursor || seen.has(data.cursor) || !(data.items ?? []).length) return items;
    seen.add(data.cursor);
    cursor = data.cursor;
  }
  throw new Error(`OnlyMonsters-Paginierung für ${path} nach ${maxPages} Seiten abgebrochen`);
}

export async function listAccounts() {
  const data = await omGet<{ accounts?: OmAccount[] }>('/api/v0/accounts', { limit: 100 });
  return data.accounts ?? [];
}

export async function listMembers() {
  const members: OmMember[] = [];
  // OnlyMonsters erlaubt hier höchstens limit=50.
  for (let offset = 0; offset < 5000; offset += 50) {
    const data = await omGet<{ items?: OmMember[] }>('/api/v0/members', { limit: 50, offset });
    const items = data.items ?? [];
    members.push(...items);
    if (items.length < 50) break;
  }
  return members;
}

export function listSubscriptions(account: OmAccount, start: string, end: string) {
  return cursorPages<OmSubscription>(platformPath(account, 'subscriptions'), { start, end });
}

export function listTransactions(account: OmAccount, start: string, end: string) {
  return cursorPages<OmTransaction>(platformPath(account, 'transactions'), { start, end });
}

export function getChatMessages(omAccountId: number, fanId: string, limit = 50) {
  // Chat- und Fan-Abrufe teilen sich das Limit von 1 Anfrage pro Sekunde und Creator.
  return perAccount(`account:${omAccountId}`, () =>
    omGet<{ items?: OmMessage[]; has_more?: boolean }>(
      `/api/v0/accounts/${omAccountId}/chats/${encodeURIComponent(fanId)}/messages`, { limit },
    )).then(data => data.items ?? [])
    // 404 = es gibt (noch) keinen Chat mit diesem Fan
    .catch(error => { if (error instanceof OmError && error.status === 404) return [] as OmMessage[]; throw error; });
}

/**
 * Eine Seite Chat-Nachrichten mit Angabe, ob es ältere gibt. Liefert OnlyMonsters einen Cursor
 * (Feld `cursor` oder `next_cursor`), kann die nächste Seite damit geholt werden; sonst ist nach einer Seite Schluss.
 * Markiert den Chat wie getChatMessages auf OnlyFans als gelesen: danach bei Bedarf markChatUnread.
 */
export async function getChatMessagesPage(omAccountId: number, fanId: string, limit = 100, cursor?: string) {
  type Page = { items?: OmMessage[]; has_more?: boolean; cursor?: string | null; next_cursor?: string | null };
  const path = `/api/v0/accounts/${omAccountId}/chats/${encodeURIComponent(fanId)}/messages`;
  const call = (l: number) => perAccount(`account:${omAccountId}`, () => omGet<Page>(path, { limit: l, cursor }));
  try {
    let data: Page;
    try { data = await call(limit); } catch (e) {
      // Unbekanntes Höchstlimit: bei 400/422 mit 50 (live geprüft) erneut versuchen.
      if (e instanceof OmError && (e.status === 400 || e.status === 422) && limit > 50) data = await call(50); else throw e;
    }
    const next = data.cursor || data.next_cursor || null;
    return { items: data.items ?? [], hasMore: !!data.has_more, cursor: typeof next === 'string' ? next : null };
  } catch (error) {
    if (error instanceof OmError && error.status === 404) return { items: [] as OmMessage[], hasMore: false, cursor: null };
    throw error;
  }
}

/**
 * Neueste Nachrichten eines Chats über mehrere Seiten (je 100, älter per message_id), höchstens `max`, neueste zuerst.
 * Markiert den Chat auf OnlyFans als gelesen: danach bei Bedarf markChatUnread.
 */
export async function getChatHistory(omAccountId: number, fanId: string, max = 300) {
  const path = `/api/v0/accounts/${omAccountId}/chats/${encodeURIComponent(fanId)}/messages`;
  const all: OmMessage[] = [];
  let before: string | undefined;
  while (all.length < max) {
    let page: { items?: OmMessage[]; has_more?: boolean };
    try {
      page = await perAccount(`account:${omAccountId}`, () => omGet<{ items?: OmMessage[]; has_more?: boolean }>(path, { limit: 100, message_id: before }));
    } catch (error) {
      if (error instanceof OmError && error.status === 404) break;
      throw error;
    }
    const items = page.items ?? [];
    all.push(...items);
    const last = items[items.length - 1];
    if (!page.has_more || !items.length || !last || String(last.id) === before) break;
    before = String(last.id);
  }
  return all.slice(0, max);
}

// Limit laut Doku: 1 Anfrage pro Sekunde für alle Creator zusammen (Endpunkt-Limit), unabhängig von den Chat-Abrufen.
export function getFan(omAccountId: number, fanId: string) {
  return perAccount('fans', () =>
    omGet<{ username?: string | null; custom_name?: string | null }>(
      `/api/v0/accounts/${omAccountId}/fans/${encodeURIComponent(fanId)}`,
    ))
    // 404 = Fan nicht mehr abrufbar (z. B. gelöscht); Name bleibt dann leer
    .catch(error => { if (error instanceof OmError && error.status === 404) return null; throw error; });
}

export type OmCampaignStats = {
  sent_messages_count?: number | null; unsent_messages_count?: number | null; replied_messages_count?: number | null;
  purchased_messages_count?: number | null; purchased_amount_gross?: number | null; reply_rate?: number | null;
};
export type OmAutoCampaign = {
  id: string; account_id: string; name?: string | null; trigger: string; status: string; created_at?: string | null;
  targeted_sends_count?: number | null; first_message_stats?: OmCampaignStats | null; follow_up_message_stats?: unknown;
};

// Auto-Message-Kampagnen (u. a. Welcome-Message) mit Summen seit Kampagnenstart.
export async function listAutoMessageCampaigns(omAccountId: number) {
  const items: OmAutoCampaign[] = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const data = await omGet<{ items?: OmAutoCampaign[]; has_more?: boolean }>(
      `/api/v0/accounts/${omAccountId}/auto-message-campaigns`, { limit: 100, offset, include_archived: 'false', format: 'plain' });
    items.push(...(data.items ?? []));
    if (!data.has_more) break;
  }
  return items;
}

export type OmUserMetrics = { user_id: number; creator_ids?: number[] | null } & Record<string, unknown>;

// Kennzahlen pro Mitarbeiter (Chatter) im Zeitraum from–to.
export async function listUserMetrics(from: string, to: string) {
  const items: OmUserMetrics[] = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    const data = await omGet<{ items?: OmUserMetrics[] }>('/api/v0/users/metrics', { from, to, limit: 100, offset });
    const page = data.items ?? [];
    items.push(...page);
    if (page.length < 100) break;
  }
  return items;
}

export type OmFanNote = { id: string; title: string | null; note: string; pinned: boolean; created_at: string; updated_at: string };

// Notizen, die das Team in OnlyMonsters zu einem Fan angelegt hat (neueste zuerst).
export function getFanNotes(omAccountId: number, fanId: string, limit = 20) {
  return omGet<{ items?: OmFanNote[] }>(`/api/v0/accounts/${omAccountId}/fans/${encodeURIComponent(fanId)}/notes`, { limit })
    .then(d => d.items ?? []);
}

/**
 * Setzt einen OnlyFans-Chat wieder auf ungelesen. Laut OnlyMonsters-Doku markiert jeder Abruf von
 * GET …/chats/{fan}/messages den Chat auf OnlyFans als gelesen; OnlyMonsters empfiehlt, danach diesen Aufruf zu machen,
 * damit die Nachricht des Fans in der Ungelesen-Liste der Chatter bleibt. Eigenes Limit: 1 Anfrage/Sekunde pro Account.
 */
export function markChatUnread(omAccountId: number, fanId: string) {
  return perAccount(`unread:${omAccountId}`, async () => {
    const url = new URL(`/api/v0/accounts/${omAccountId}/chats/${encodeURIComponent(fanId)}/mark-as-unread`, BASE_URL);
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await fetch(url, { method: 'POST', headers: { 'x-om-auth-token': apiKey(), Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.status === 204 || response.ok) return true;
      // 429 und unbekannter Ausgang (502/504) dürfen laut Doku wiederholt werden (idempotent).
      if ([429, 502, 504].includes(response.status)) { await sleep(1500 * (attempt + 1)); continue; }
      throw new OmError(response.status, `OnlyMonsters HTTP ${response.status} für mark-as-unread`);
    }
    throw new OmError(502, 'mark-as-unread: OnlyMonsters antwortet nicht');
  });
}

export type OmMassMessage = {
  id: string; status?: string | null; created_at?: string | null; created_by?: { type?: string | null; id?: string | null } | null;
  message?: { text?: string | null; price_gross?: number | null } | null;
  stats?: { sent_messages_count?: number | null; viewed_messages_count?: number | null; purchased_messages_count?: number | null; purchased_amount_gross?: number | null } | null;
};

/** Mass Messages eines Accounts, neueste zuerst, bis `since` (Cursor = created_at des letzten Eintrags). */
export async function listMassMessages(omAccountId: number, since: string, maxPages = 20) {
  const items = new Map<string, OmMassMessage>();
  let to: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const data = await omGet<{ items?: OmMassMessage[]; has_more?: boolean }>(`/api/v0/accounts/${omAccountId}/mass-messages`, { limit: 100, to });
    const list = data.items ?? [];
    for (const m of list) items.set(String(m.id), m);
    const last = list.filter(m => m.created_at).at(-1)?.created_at;
    if (!data.has_more || !last || last < since || last === to) break;
    to = last;
  }
  return [...items.values()];
}

export type OmPriorityCampaign = {
  id: string; name?: string | null; status?: string | null; created_at?: string | null; created_by?: { id?: string | null } | null;
  messages?: { step?: number | null; text?: string | null; price_gross?: number | null }[] | null;
  targeted_recipients_count?: number | null;
  stats?: OmCampaignStats | null;
};

export async function listPriorityCampaigns(omAccountId: number) {
  const items: OmPriorityCampaign[] = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const data = await omGet<{ items?: OmPriorityCampaign[]; has_more?: boolean }>(
      `/api/v0/accounts/${omAccountId}/priority-mass-message-campaigns`, { limit: 100, offset, include_archived: 'false', text_format: 'plain' });
    items.push(...(data.items ?? []));
    if (!data.has_more) break;
  }
  return items;
}

/** Fan-IDs mit Chat-Aktivität in den letzten 2 Tagen (OnlyMonsters liefert keinen Online-Status). */
export function listActiveFans(omAccountId: number) {
  // Gleiches Limit wie getFan (1 Anfrage pro Sekunde für alle Creator): Parallel gestartet endete jede Nacht ein Creator mit 429.
  return perAccount('fans', () => omGet<{ fan_ids?: (string | number)[] }>(`/api/v0/accounts/${omAccountId}/fans`, { limit: 10000 })).then(d => (d.fan_ids ?? []).map(String));
}
