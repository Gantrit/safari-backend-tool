// Shift Report (kompaktes Format seit 15.12.2026): reine Logik ohne Datenbank (Tests in tests/shift-reports.test.ts).
import { isDay } from './mass-plan.ts';

export const SHIFTS = [1, 2, 3] as const;
// Drei Schichten à 8 Stunden, fest nach philippinischer Zeit (6–14, 14–22, 22–6 Uhr, UTC+8 ohne Sommerzeit). In Berlin sind das
// im Winter 23–7, 7–15, 15–23 Uhr und im Sommer 0–8, 8–16, 16–24 Uhr. Ein Schichttag beginnt mit Shift 1, also um 22 Uhr UTC;
// Shift 1 zählt damit immer zu dem Tag, an dem sie endet.
const HOUR = 3_600_000;
const DAY_OFFSET = 2 * HOUR;

export function shiftAt(now: number): { day: string; shift: number } {
  const at = new Date(now + DAY_OFFSET);
  return { day: at.toISOString().slice(0, 10), shift: Math.floor(at.getUTCHours() / 8) + 1 };
}

/** Vorschlag für einen neuen Report. In der ersten Stunde einer Schicht wird meist noch der Report der vorigen geschrieben. */
export const suggestShift = (now: number) => shiftAt(now - HOUR);

/** Uhrzeiten einer Schicht in Berliner Zeit, z. B. „23–07“. */
export function shiftHours(shift: number, day: string, tz = 'Europe/Berlin') {
  const start = Date.parse(`${day}T00:00:00Z`) - DAY_OFFSET + (shift - 1) * 8 * HOUR;
  const hour = (at: number) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(at);
  const end = hour(start + 8 * HOUR);
  return `${hour(start)}–${end === '00' ? '24' : end}`;
}

// OnlyFans behält 20 %: Vorschlag für Net, im Formular überschreibbar.
export const NET_SHARE = 0.8;

export const COUNT_FIELDS = ['mm_replies', 'chat_engagements', 'ppvs_sent', 'ppvs_unlocked'] as const;
export const MONEY_FIELDS = ['gross', 'net'] as const;
export const TEXT_FIELDS = ['needs', 'buyers', 'notes'] as const;
export type NumberField = (typeof COUNT_FIELDS)[number] | (typeof MONEY_FIELDS)[number];
export type TextField = (typeof TEXT_FIELDS)[number];

export type ReportInput = { day: string; shift: number; creator_slug: string } & Record<NumberField, number | null> & Record<TextField, string>;
export type ShiftReport = ReportInput & { id: string; created_by: string; created_at: string; updated_at: string };

export const suggestNet = (gross: number) => Math.round(gross * NET_SHARE * 100) / 100;

/** Zahl aus dem Formular: leer = null (nicht erfasst, wird „—“), „1.234,50“ und „1,234.50“ werden erkannt. undefined = ungültig. */
export function parseNumber(v: unknown, integer: boolean): number | null | undefined {
  if (v == null || v === '') return null;
  let s = String(v).trim().replace(/[$€\s]/g, '');
  if (!s) return null;
  if (!/^\d[\d.,]*$/.test(s)) return undefined;
  const sep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  // Letztes Trennzeichen mit 1–2 Stellen dahinter = Dezimalstelle, alle anderen sind Tausendertrenner.
  if (sep >= 0 && s.length - sep - 1 <= 2) s = `${s.slice(0, sep).replace(/[.,]/g, '')}.${s.slice(sep + 1) || '0'}`;
  else s = s.replace(/[.,]/g, '');
  const n = Number(s);
  return Number.isFinite(n) && n <= 10_000_000 && (!integer || Number.isInteger(n)) ? n : undefined;
}

/** Prüft das Formular. error nennt das Feld, das nicht stimmt. */
export function cleanReportInput(v: Record<string, unknown>, today: string): { ok: true; value: ReportInput } | { ok: false; error: string } {
  if (!isDay(v.day) || v.day > today) return { ok: false, error: 'day' };
  const shift = Number(v.shift);
  if (!(SHIFTS as readonly number[]).includes(shift)) return { ok: false, error: 'shift' };
  if (typeof v.creator_slug !== 'string' || !/^[a-z0-9-]{1,40}$/.test(v.creator_slug)) return { ok: false, error: 'creator_slug' };
  const nums = {} as Record<NumberField, number | null>;
  for (const f of [...MONEY_FIELDS, ...COUNT_FIELDS]) {
    const n = parseNumber(v[f], (COUNT_FIELDS as readonly string[]).includes(f));
    if (n === undefined) return { ok: false, error: f };
    nums[f] = n;
  }
  if (nums.gross == null) return { ok: false, error: 'gross' };
  if (nums.net != null && nums.net > nums.gross) return { ok: false, error: 'net' };
  if (nums.ppvs_sent != null && nums.ppvs_unlocked != null && nums.ppvs_unlocked > nums.ppvs_sent) return { ok: false, error: 'ppvs_unlocked' };
  const texts = {} as Record<TextField, string>;
  for (const f of TEXT_FIELDS) texts[f] = typeof v[f] === 'string' ? (v[f] as string).trim().slice(0, 4000) : '';
  return { ok: true, value: { day: v.day, shift, creator_slug: v.creator_slug, ...nums, ...texts } };
}

export type Totals = { reports: number; rate: number | null } & Record<NumberField, number | null>;

/** Summen über Reports. Nicht erfasste Felder zählen nicht als 0: ohne einen einzigen Wert bleibt die Summe null. */
export function totals(rows: ShiftReport[]): Totals {
  const sum = (f: NumberField) => {
    const vals = rows.map(r => r[f]).filter((n): n is number => n != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  };
  const both = rows.filter(r => r.ppvs_sent != null && r.ppvs_unlocked != null);
  const sent = both.reduce((a, r) => a + r.ppvs_sent!, 0);
  return {
    reports: rows.length, gross: sum('gross'), net: sum('net'), mm_replies: sum('mm_replies'), chat_engagements: sum('chat_engagements'),
    ppvs_sent: sum('ppvs_sent'), ppvs_unlocked: sum('ppvs_unlocked'),
    rate: sent ? both.reduce((a, r) => a + r.ppvs_unlocked!, 0) / sent : null,
  };
}

/** Gruppiert nach Creator, Shift oder Person, höchster Umsatz zuerst (Shifts in Reihenfolge). */
export function groupTotals(rows: ShiftReport[], by: 'creator_slug' | 'shift' | 'created_by') {
  const map = new Map<string, ShiftReport[]>();
  for (const r of rows) map.set(String(r[by]), [...(map.get(String(r[by])) ?? []), r]);
  const out = [...map.entries()].map(([key, list]) => ({ key, ...totals(list) }));
  return by === 'shift' ? out.sort((a, b) => Number(a.key) - Number(b.key)) : out.sort((a, b) => (b.gross ?? 0) - (a.gross ?? 0));
}
