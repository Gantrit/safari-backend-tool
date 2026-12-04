// Einteilung der Abos wie bei CreatorHero, aus den OnlyFans-Feldern, die OnlyMonsters liefert.
// - Paid:  Fan hat für das Abo bezahlt (price_gross > 0), auch mit Rabatt-Promo.
// - Trial: kostenloses Abo über eine Promo/Free-Trial (type "promo", "trial" oder "personal_trial", Preis 0).
// - Free:  kostenloses Abo ohne Promo, z. B. auf einem Free-Account (type "regular", Preis 0).
// Verlängerungen (action "prolong") sind keine neuen Subs.

export type SubKind = 'paid' | 'free' | 'trial';
export const SUB_KINDS: SubKind[] = ['paid', 'free', 'trial'];
export const SUB_KIND_LABEL: Record<SubKind, string> = { paid: 'Paid', free: 'Free', trial: 'Trial' };

export type SubFields = { price_gross: number | string | null; type: string | null; action: string | null };

export function classifySub(s: SubFields): SubKind {
  const price = s.price_gross == null ? 0 : Number(s.price_gross);
  if (price > 0) return 'paid';
  const type = (s.type ?? '').toLowerCase();
  if (type === 'promo' || type === 'trial' || type === 'personal_trial') return 'trial';
  return 'free';
}

// Neue Subs = Erst-Abos und Rückkehrer (wie CreatorHero), ohne Verlängerungen.
export function isNewSub(s: Pick<SubFields, 'action'>) {
  return s.action !== 'prolong';
}

export const isReturning = (s: Pick<SubFields, 'action'>) => s.action === 'return';

// Aufschlüsselung neuer Subs: Erst-Abos und Rückkehrer getrennt, je Gruppe der Stand der ersten Nachricht.
// 'pending' = Chat noch nicht vom Tool gelesen.
export type SubGroup = 'first' | 'returning';
export const SUB_GROUPS: SubGroup[] = ['first', 'returning'];
export type ReplyStatus = 'replied' | 'seen' | 'unseen' | 'no_message' | 'pending';
export const REPLY_STATUSES: ReplyStatus[] = ['replied', 'seen', 'unseen', 'no_message', 'pending'];
export type GroupCounts = { total: number; checked: number; notReplied: number } & Record<ReplyStatus, number>;

export function countGroup(statuses: ReplyStatus[]): GroupCounts {
  const out = { total: statuses.length, checked: 0, notReplied: 0, replied: 0, seen: 0, unseen: 0, no_message: 0, pending: 0 };
  for (const s of statuses) {
    out[s]++;
    if (s !== 'pending') out.checked++;
    if (s !== 'pending' && s !== 'replied') out.notReplied++;
  }
  return out;
}

export function breakdown<T>(rows: T[], group: (r: T) => SubGroup, status: (r: T) => ReplyStatus) {
  const pick = (g?: SubGroup) => countGroup(rows.filter(r => g === undefined || group(r) === g).map(status));
  return { all: pick(), first: pick('first'), returning: pick('returning') };
}
