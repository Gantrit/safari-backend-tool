// Reine Logik für den Creator-Abgleich (ohne Datenbank, siehe tests/creator-sync.test.ts).

type Account = { id: number; platform: string; platform_account_id: number | string };
export type StoredCreator = { om_account_id: number; platform: string; platform_account_id: string; active: boolean; updated_at: string | null };

const DAY = 86400_000;
/** Weiter zurück holt ein Lauf Lücken nicht nach. */
export const MAX_CATCH_UP_DAYS = 45;

const accountKey = (platform: string, id: number | string) => `${platform.toLowerCase()}:${id}`;

/**
 * Vergleicht die Accounts von OnlyMonsters mit den gespeicherten Creatorn.
 * - rekey: derselbe OnlyFans-/Fansly-Account kommt unter neuer OM-ID (in OnlyMonsters neu verbunden).
 * - resumeFrom: war ein Creator weg und ist wieder da, ab wann seine Daten fehlen (zwei Tage Puffer).
 */
export function planCreators<T extends Account>(accounts: T[], stored: StoredCreator[]) {
  const byKey = new Map(stored.map(c => [accountKey(c.platform, c.platform_account_id), c]));
  // Liefert OnlyMonsters denselben Account doppelt (alte und neue Verbindung), zählt die neueste.
  const unique = new Map<string, T>();
  for (const a of accounts) {
    const key = accountKey(a.platform, a.platform_account_id);
    const seen = unique.get(key);
    if (!seen || a.id > seen.id) unique.set(key, a);
  }
  const rekey: { from: number; to: number }[] = [];
  const resumeFrom = new Map<number, number>();
  for (const [key, a] of unique) {
    const known = byKey.get(key);
    if (!known) continue;
    const moved = Number(known.om_account_id) !== a.id;
    if (moved) rekey.push({ from: Number(known.om_account_id), to: a.id });
    const lastSeen = Date.parse(known.updated_at ?? '');
    if ((moved || !known.active) && Number.isFinite(lastSeen)) resumeFrom.set(a.id, lastSeen - 2 * DAY);
  }
  return { accounts: [...unique.values()], rekey, resumeFrom };
}

/** Tage, die ein Lauf abdecken muss: mindestens `days`, nach Ausfällen bis vor den letzten gelungenen Lauf zurück. */
export function catchUpDays(days: number, lastGoodRun: string | null | undefined, now = Date.now()) {
  const last = Date.parse(lastGoodRun ?? '');
  if (!Number.isFinite(last)) return days;
  return Math.min(MAX_CATCH_UP_DAYS, Math.max(days, Math.ceil((now - last) / DAY) + 1));
}

/** Start des Zeitraums für einen Creator (frühester der beiden Zeitpunkte, höchstens MAX_CATCH_UP_DAYS zurück). */
export function rangeStart(defaultStart: number, resumeFrom: number | undefined, now = Date.now()) {
  return new Date(Math.max(now - MAX_CATCH_UP_DAYS * DAY, Math.min(defaultStart, resumeFrom ?? defaultStart))).toISOString();
}
