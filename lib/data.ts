import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

// Zeitpunkt der Anfrage (Server-Komponenten rendern pro Request).
export const requestTime = () => Date.now();

export const APP_TZ = process.env.APP_TIMEZONE || 'Europe/Berlin';

export function dayKey(iso: string | Date, tz = APP_TZ) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

export function lastDays(count: number, tz = APP_TZ) {
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i--) keys.push(dayKey(new Date(Date.now() - i * 86400_000), tz));
  return [...new Set(keys)];
}

export type RangeKey = 'today' | '7d' | '30d';
export const RANGE_DAYS: Record<RangeKey, number> = { today: 1, '7d': 7, '30d': 30 };
export const RANGE_LABEL: Record<RangeKey, string> = { today: 'Heute', '7d': '7 Tage', '30d': '30 Tage' };

export function parseRange(value: string | string[] | undefined): RangeKey {
  return value === '7d' || value === '30d' ? value : 'today';
}

// Supabase liefert höchstens 1000 Zeilen pro Abfrage; hier wird seitenweise geladen.
export async function selectAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000,
) {
  const rows: T[] = [];
  for (let from = 0; from < 100_000; from += pageSize) {
    const { data, error } = await build(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

export type Creator = { om_account_id: number; platform: string; platform_account_id: string; username: string | null; name: string | null };

export async function loadCreators(db: SupabaseClient) {
  const { data, error } = await db.from('bt_creators').select('om_account_id, platform, platform_account_id, username, name').eq('active', true).order('name');
  if (error) throw new Error(error.message);
  return (data ?? []) as Creator[];
}

export const creatorLabel = (c: Pick<Creator, 'name' | 'username'> | undefined) => c?.name || c?.username || '—';

// Käufe: bezahlte Nachrichten, gekaufte Posts, Livestreams
export function isSale(type: string | null) { return !!type && /^(payment for|post purchase|live stream)/i.test(type); }
export function isTip(type: string | null) { return !!type && /^tip/i.test(type); }

export const money = (value: number) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
export const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)} %` : '—');

export function hourOf(iso: string, tz = APP_TZ) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date(iso)));
}

// "Subscription", "Recurring subscription" usw.
export function isSubscriptionPayment(type: string | null) { return !!type && /subscription/i.test(type); }
