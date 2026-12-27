// Reine Logik: welche neuen Subs der Welcome-Check als Nächstes liest (siehe tests/welcome-queue.test.ts).

export type WelcomeSub = { om_account_id: number; fan_id: string; subscribed_at: string };
export type WelcomeCheck = WelcomeSub & { status: string; checked_at: string };

const HOUR = 3600_000;
const keyOf = (s: { om_account_id: number; fan_id: string }) => `${s.om_account_id}:${s.fan_id}`;

/**
 * Pro Fan zählt das neueste Abo. Reihenfolge: nie geprüfte Abos (neueste zuerst, bis zum Anfang von `subs` zurück),
 * danach unbeantwortete der letzten `recheckHours` Stunden (am längsten nicht geprüfte zuerst).
 * Beantwortete und vor weniger als `minAgeMs` geprüfte Abos entfallen.
 */
export function welcomeQueue(subs: WelcomeSub[], checks: WelcomeCheck[], now: number, recheckHours: number, minAgeMs = 0) {
  const latest = new Map<string, WelcomeSub>();
  for (const s of subs) {
    const seen = latest.get(keyOf(s));
    if (!seen || Date.parse(s.subscribed_at) > Date.parse(seen.subscribed_at)) latest.set(keyOf(s), s);
  }
  const known = new Map(checks.map(c => [keyOf(c), c]));
  const unchecked: WelcomeSub[] = [];
  const recheck: { sub: WelcomeSub; at: number }[] = [];
  let replied = 0;
  for (const [key, sub] of latest) {
    const c = known.get(key);
    // Der gespeicherte Stand gilt nur für genau dieses Abo, nicht für ein früheres desselben Fans.
    if (!c || Date.parse(c.subscribed_at) !== Date.parse(sub.subscribed_at)) { unchecked.push(sub); continue; }
    if (c.status === 'replied') { replied++; continue; }
    const at = Date.parse(c.checked_at);
    if (Date.parse(sub.subscribed_at) >= now - recheckHours * HOUR && now - at >= minAgeMs) recheck.push({ sub, at });
  }
  unchecked.sort((a, b) => Date.parse(b.subscribed_at) - Date.parse(a.subscribed_at));
  recheck.sort((a, b) => a.at - b.at);
  return { queue: [...unchecked, ...recheck.map(r => r.sub)], unchecked: unchecked.length, replied };
}
