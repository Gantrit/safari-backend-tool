// Tagesgrenzen in einer Zeitzone (z. B. Europe/Berlin) als UTC-Zeitpunkte.
function offsetMs(at: number, tz: string) {
  const local = Date.parse(new Date(at).toLocaleString('en-US', { timeZone: tz }) + ' UTC');
  const utc = Date.parse(new Date(at).toLocaleString('en-US', { timeZone: 'UTC' }) + ' UTC');
  return local - utc;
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
