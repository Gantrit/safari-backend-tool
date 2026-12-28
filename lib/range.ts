// Zeiträume für alle Kennzahlen. Tagesgrenze ist immer 0 Uhr in der App-Zeitzone (Europe/Berlin).
import { dayKeyIn, dayStartUtc, isDay } from './time.ts';

export type RangeKey = 'today' | 'yesterday' | '7d' | '30d' | 'this_week' | 'last_week' | 'this_month' | 'last_month' | 'all' | 'custom';
// Schnellleiste: Today, Yesterday, 7 days; alles andere im Menü „More“.
export const QUICK_RANGES: RangeKey[] = ['today', 'yesterday', '7d'];
export const MORE_RANGES: RangeKey[] = ['30d', 'this_week', 'last_week', 'this_month', 'last_month', 'all'];
const KEYS = new Set<string>([...QUICK_RANGES, ...MORE_RANGES, 'custom']);
// Erster Tag mit Daten im Tool (erster Sync am 02.12.2026); "All time" beginnt hier.
export const DATA_START_DAY = '2026-12-01';

export type DateRange = {
  key: RangeKey;
  fromDay: string; // YYYY-MM-DD, inklusive
  toDay: string;   // YYYY-MM-DD, inklusive
  days: string[];
  fromIso: string; // 0:00 des ersten Tages als UTC
  toIso: string;   // Ende des letzten Tages bzw. jetzt
  hourly: boolean; // nur ein Tag: Graphen pro Stunde
};

/** Längster eigener Zeitraum: zehn Jahre. */
const MAX_DAYS = 3660;

export function addDays(day: string, n: number) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < MAX_DAYS; d = addDays(d, 1)) out.push(d);
  return out;
}

const weekday = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7; // Montag = 0

function bounds(key: RangeKey, today: string): [string, string] {
  const monthStart = `${today.slice(0, 8)}01`;
  switch (key) {
    case 'yesterday': return [addDays(today, -1), addDays(today, -1)];
    case '7d': return [addDays(today, -6), today];
    case '30d': return [addDays(today, -29), today];
    case 'this_week': return [addDays(today, -weekday(today)), today];
    case 'last_week': { const start = addDays(today, -weekday(today) - 7); return [start, addDays(start, 6)]; }
    case 'this_month': return [monthStart, today];
    case 'last_month': { const end = addDays(monthStart, -1); return [`${end.slice(0, 8)}01`, end]; }
    case 'all': return [DATA_START_DAY < today ? DATA_START_DAY : today, today];
    default: return [today, today];
  }
}

export function resolveRange(params: { range?: string; from?: string; to?: string }, now: number, tz: string, fallback: RangeKey = 'today'): DateRange {
  const today = dayKeyIn(now, tz);
  const key = (params.range && KEYS.has(params.range) ? params.range : fallback) as RangeKey;
  let from: string, to: string;
  if (key === 'custom') {
    from = isDay(params.from) ? params.from : today;
    to = isDay(params.to) ? params.to : from;
    if (to < from) [from, to] = [to, from];
    if (to > today) to = today;
    if (from > to) from = to;
    const oldest = addDays(to, 1 - MAX_DAYS);
    if (from < oldest) from = oldest;
  } else {
    [from, to] = bounds(key, today);
  }
  const nextStart = dayStartUtc(addDays(to, 1), tz).getTime();
  return {
    key, fromDay: from, toDay: to, days: daysBetween(from, to),
    fromIso: dayStartUtc(from, tz).toISOString(),
    toIso: new Date(Math.min(nextStart - 1, Math.max(now, dayStartUtc(to, tz).getTime()))).toISOString(),
    hourly: from === to,
  };
}

/**
 * Liegt der Zeitpunkt im Zeitraum? Als Zeit verglichen, nicht als Text: Supabase schreibt „…00:00:00+00:00“, fromIso endet auf „.000Z“,
 * dadurch fiele ein Verkauf genau um Mitternacht heraus.
 */
export function inRange(iso: string, r: Pick<DateRange, 'fromIso' | 'toIso'>) {
  const at = Date.parse(iso);
  return at >= Date.parse(r.fromIso) && at <= Date.parse(r.toIso);
}

// Zum Vergleich: gleich langer Zeitraum direkt davor.
export function previousRange(r: DateRange, tz: string): DateRange {
  const len = r.days.length;
  const to = addDays(r.fromDay, -1);
  const from = addDays(to, -(len - 1));
  return {
    key: 'custom', fromDay: from, toDay: to, days: daysBetween(from, to),
    fromIso: dayStartUtc(from, tz).toISOString(),
    toIso: new Date(dayStartUtc(r.fromDay, tz).getTime() - 1).toISOString(),
    hourly: len === 1,
  };
}

export function rangeQuery(r: Pick<DateRange, 'key' | 'fromDay' | 'toDay'>) {
  return r.key === 'custom' ? { range: 'custom', from: r.fromDay, to: r.toDay } : { range: r.key };
}
