// Datum und Uhrzeit in einer Zeitzone (z. B. Europe/Berlin).

// Ein Intl.DateTimeFormat zu bauen kostet rund 50-mal so viel wie es zu benutzen; bei tausenden Zeilen pro Seite sind das Sekunden.
const formats = new Map<string, Intl.DateTimeFormat>();
function cachedFormat(name: string, locale: string, options: Intl.DateTimeFormatOptions) {
  let format = formats.get(name);
  if (!format) formats.set(name, format = new Intl.DateTimeFormat(locale, options));
  return format;
}

/** Kalendertag (YYYY-MM-DD) in der Zeitzone. */
export const dayKeyIn = (at: number | string | Date, tz: string) =>
  cachedFormat(`day:${tz}`, 'en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));

/** Stunde (0–23) in der Zeitzone. */
export const hourIn = (at: number | string | Date, tz: string) =>
  Number(cachedFormat(`hour:${tz}`, 'en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date(at)));

/** Echter Kalendertag im Format YYYY-MM-DD; „2026-02-31“ oder „2026-13-45“ gelten nicht. */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const at = Date.parse(`${value}T12:00:00Z`);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value;
}

/** Tagesgrenzen als UTC-Zeitpunkte: Abstand der Zeitzone zu UTC. */
function offsetMs(at: number, tz: string) {
  const local = cachedFormat(`full:${tz}`, 'en-US', {
    timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).format(new Date(at));
  return Date.parse(`${local} UTC`) - Math.floor(at / 1000) * 1000;
}

export function dayStartUtc(day: string, tz: string) {
  const guess = Date.parse(`${day}T00:00:00Z`);
  const first = guess - offsetMs(guess, tz);
  // bei Zeitumstellung einmal nachkorrigieren
  return new Date(guess - offsetMs(first, tz));
}

export function dayRangeUtc(day: string, tz: string) {
  const start = dayStartUtc(day, tz);
  const next = new Date(Date.parse(`${day}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);
  return { from: start.toISOString(), to: new Date(dayStartUtc(next, tz).getTime() - 1).toISOString() };
}

/** Kurzes ungefähres Alter: 35m, 5h, 2d, 1w, 3mo, 1y (Tans Vorgabe 6.12.: „2d, 1w, 1mo“ reicht). */
export function compactAge(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  if (d < 30) return `${Math.floor(d / 7)}w`;
  if (d < 365) return `${Math.floor(d / 30)}mo`;
  return `${Math.floor(d / 365)}y`;
}
