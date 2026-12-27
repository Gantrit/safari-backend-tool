// Fan-Namen: welche Fans als Nächstes bei OnlyMonsters nachgeschlagen werden, und welcher Name angezeigt wird.
// Reine Logik ohne Datenbank, damit sie getestet werden kann.
export type FanName = { om_account_id: number; fan_id: string; username: string | null; custom_name: string | null; updated_at?: string | null };

/** Der Name, den die Chatter in OnlyMonsters vergeben haben; ohne eigenen Namen @username, sonst die Fan-Nummer. */
export const fanLabel = (f: Pick<FanName, 'username' | 'custom_name'> | null | undefined, fanId: string) =>
  f?.custom_name?.trim() || (f?.username ? `@${f.username}` : `Fan ${fanId}`);

const HOUR = 3600_000;
/** Name fehlt oder wurde länger nicht abgeglichen (Chatter ändern Namen jederzeit). */
export const nameIsStale = (updatedAt: string | null | undefined, now: number, hours: number) => {
  const at = Date.parse(updatedAt ?? '');
  return !Number.isFinite(at) || now - at > hours * HOUR;
};

/**
 * Reihenfolge eines Creators: Käufer ohne Namen (höchste Ausgaben zuerst), aktive Chats (Name älter als 20 Std.),
 * Abonnenten ohne Namen, danach Käufer, deren Name älter als 7 Tage ist (älteste zuerst).
 * `known` = Fan-ID → letzter Abgleich; `buyers` ist nach Ausgaben sortiert.
 */
export function fanNameQueue(input: { buyers: string[]; active: string[]; subscribers: string[]; known: Map<string, string | null> }, now: number) {
  const { buyers, active, subscribers, known } = input;
  const at = (id: string) => Date.parse(known.get(id) ?? '') || 0;
  return [...new Set([
    ...buyers.filter(id => !known.has(id)),
    ...active.filter(id => nameIsStale(known.get(id), now, 20)).sort((a, b) => at(a) - at(b)),
    ...subscribers.filter(id => !known.has(id)),
    ...buyers.filter(id => known.has(id) && nameIsStale(known.get(id), now, 7 * 24)).sort((a, b) => at(a) - at(b)),
  ])];
}
