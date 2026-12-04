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
