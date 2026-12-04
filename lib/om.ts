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

async function omGet<T>(path: string, query: Record<string, string | number | undefined> = {}, attempt = 0): Promise<T> {
  const url = new URL(path, BASE_URL);
  for (const [name, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(name, String(value));
  const response = await fetch(url, { headers: { 'x-om-auth-token': apiKey(), Accept: 'application/json' }, cache: 'no-store' });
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
  const wait = (lastCall.get(key) ?? 0) + 1050 - Date.now();
  if (wait > 0) await sleep(wait);
  lastCall.set(key, Date.now());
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

export function getFan(omAccountId: number, fanId: string) {
  return perAccount(`account:${omAccountId}`, () =>
    omGet<{ username?: string | null; custom_name?: string | null }>(
      `/api/v0/accounts/${omAccountId}/fans/${encodeURIComponent(fanId)}`,
    ))
    // 404 = Fan nicht mehr abrufbar (z. B. gelöscht); Name bleibt dann leer
    .catch(error => { if (error instanceof OmError && error.status === 404) return null; throw error; });
}
