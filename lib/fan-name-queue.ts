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
 * Reihenfolge über alle Creator zusammen (OnlyMonsters erlaubt insgesamt 1 Abruf pro Sekunde): neue Subs ohne Namen, Käufer ohne Namen
 * (höchste Ausgaben zuerst), aktive Chats (Name älter als 20 Std.), übrige Abonnenten ohne Namen, danach Käufer, deren Name
 * älter als 7 Tage ist (älteste zuerst). Alle Einträge sind Schlüssel "account:fan"; `known` = Schlüssel → letzter Abgleich.
 */
export function fanNameQueue(input: { fresh: string[]; buyers: { key: string; spent: number }[]; active: string[]; subscribers: string[]; known: Map<string, string | null> }, now: number) {
  const { fresh, active, subscribers, known } = input;
  const buyers = [...input.buyers].sort((a, b) => b.spent - a.spent).map(b => b.key);
  const at = (key: string) => Date.parse(known.get(key) ?? '') || 0;
  return [...new Set([
    ...fresh.filter(key => !known.has(key)),
    ...buyers.filter(key => !known.has(key)),
    ...active.filter(key => nameIsStale(known.get(key), now, 20)).sort((a, b) => at(a) - at(b)),
    ...subscribers.filter(key => !known.has(key)),
    ...buyers.filter(key => known.has(key) && nameIsStale(known.get(key), now, 7 * 24)).sort((a, b) => at(a) - at(b)),
  ])];
}
