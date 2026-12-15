import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

// Zeitpunkt der Anfrage (Server-Komponenten rendern pro Request).
export const requestTime = () => Date.now();

export const APP_TZ = process.env.APP_TIMEZONE || 'Europe/Berlin';

export function dayKey(iso: string | number | Date, tz = APP_TZ) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

import type { DateRange } from '@/lib/range';
import { fmtShortDay, type Dict } from '@/lib/i18n';

// Zeitachse für Graphen: ein Tag = pro Stunde, sonst pro Tag.
export function timeAxis(range: DateRange, t: Dict) {
  const hourly = range.hourly;
  const buckets: (string | number)[] = hourly ? Array.from({ length: 24 }, (_, h) => h) : range.days;
  const labels = hourly ? buckets.map(h => t.common.oclock(h as number)) : range.days.map(d => fmtShortDay(t.lang, d));
  const bucketOf = (iso: string) => hourly ? hourOf(iso) : dayKey(iso);
  const series = <T,>(rows: T[], at: (r: T) => string, value: (r: T) => number = () => 1) => {
    const map = new Map<string | number, number>();
    for (const r of rows) { const b = bucketOf(at(r)); map.set(b, (map.get(b) ?? 0) + value(r)); }
    return buckets.map(b => map.get(b) ?? 0);
  };
  return { labels, series, bucketOf };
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
  // Ausgeblendete Creator (Settings → Creators, z. B. Alanna) fehlen überall; ihre Daten bleiben in der Datenbank.
  // Fehlt die Spalte archived noch (Migration 009), gilt die alte Abfrage.
  const base = () => db.from('bt_creators').select('om_account_id, platform, platform_account_id, username, name').eq('active', true);
  let { data, error } = await base().eq('archived', false).order('name');
  if (error && /archived/.test(error.message)) ({ data, error } = await base().order('name'));
  if (error) throw new Error(error.message);
  return (data ?? []) as Creator[];
}

export const creatorLabel = (c: Pick<Creator, 'name' | 'username'> | undefined) => c?.name || c?.username || '—';

// Käufe: bezahlte Nachrichten, gekaufte Posts, Livestreams
export function isSale(type: string | null) { return !!type && /^(payment for|post purchase|live stream)/i.test(type); }
export function isTip(type: string | null) { return !!type && /^tip/i.test(type); }

export const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)} %` : '—');

export function hourOf(iso: string, tz = APP_TZ) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date(iso)));
}

// "Subscription", "Recurring subscription" usw.
export function isSubscriptionPayment(type: string | null) { return !!type && /subscription/i.test(type); }
