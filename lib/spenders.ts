// Top Spenders (Tan 16.12.2026): wer im Zeitraum am meisten ausgab und ob seine OnlyMonsters-Notizen vollständig sind.
// Reine Logik ohne Datenbank, damit sie getestet werden kann.
import { notesTier, requiredFields, type NotesField, type NotesTier, type Targets } from './targets.ts';

export type Tx = { om_account_id: number; fan_id: string | null; amount: number | string; type: string | null; occurred_at: string };
export type NotesCheck = { om_account_id: number; fan_id: string; filled: string[] | null; missing: string[] | null; note_count: number | null; checked_at: string };

/** Ausgaben wie überall im Tool: PPV/Posts/Livestream + Trinkgeld, keine Abos. */
export const isSale = (type: string | null) => /^(payment for|post purchase|live stream)/i.test(type ?? '');
export const isTip = (type: string | null) => /^tip/i.test(type ?? '');

export type NotesStatus = 'ok' | 'missing' | 'empty' | 'unchecked' | 'not_required';
export const NOTES_STATUSES: NotesStatus[] = ['missing', 'empty', 'unchecked', 'ok', 'not_required'];

export type SpenderRow = {
  om_account_id: number; fan_id: string; key: string;
  spent: number; sales: number; tips: number; buys: number; lastBuyAt: string;
  lifetime: number; tier: NotesTier; required: string[]; missing: string[]; filled: string[];
  noteCount: number | null; checkedAt: string | null; status: NotesStatus;
};

/** Käufe im Zeitraum je Fan zusammenfassen (höchste Ausgaben zuerst). */
export function spendByFan(txs: Tx[]) {
  const out = new Map<string, { om_account_id: number; fan_id: string; spent: number; sales: number; tips: number; buys: number; lastBuyAt: string }>();
  for (const t of txs) {
    if (!t.fan_id) continue;
    const sale = isSale(t.type), tip = isTip(t.type);
    if (!sale && !tip) continue;
    const amount = Number(t.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const k = `${t.om_account_id}:${t.fan_id}`;
    const r = out.get(k) ?? { om_account_id: t.om_account_id, fan_id: String(t.fan_id), spent: 0, sales: 0, tips: 0, buys: 0, lastBuyAt: t.occurred_at };
    r.spent += amount;
    if (sale) r.sales += amount; else r.tips += amount;
    r.buys++;
    if (Date.parse(t.occurred_at) > Date.parse(r.lastBuyAt)) r.lastBuyAt = t.occurred_at;
    out.set(k, r);
  }
  return [...out.entries()].map(([key, r]) => ({ key, ...r, spent: round2(r.spent), sales: round2(r.sales), tips: round2(r.tips) }))
    .sort((a, b) => b.spent - a.spent || Date.parse(b.lastBuyAt) - Date.parse(a.lastBuyAt));
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Notiz-Status eines Fans. Pflichtfelder hängen an den Gesamtausgaben (ab $20 Grundfelder, ab $100 alle).
 * Prüfung älter als der letzte Kauf zählt trotzdem (Felder ändern sich selten), fehlt sie ganz: „unchecked“ (Anzeige —).
 */
export function notesStatus(lifetime: number, check: NotesCheck | undefined, fields: NotesField[], targets: Pick<Targets, 'notes_min_spend' | 'notes_big_spend'>) {
  const tier = notesTier(lifetime, targets);
  const required = requiredFields(fields, tier);
  if (!check) return { tier, required, missing: [] as string[], filled: [] as string[], status: (tier === 'none' ? 'not_required' : 'unchecked') as NotesStatus };
  const known = new Set([...(check.filled ?? []), ...(check.missing ?? [])]);
  const filled = (check.filled ?? []).filter(f => required.includes(f));
  // Feld neu in der Vorlage und noch nicht geprüft: als fehlend zählen, bis die nächste Prüfung läuft.
  const missing = required.filter(f => !filled.includes(f) && (known.has(f) ? (check.missing ?? []).includes(f) : true));
  let status: NotesStatus;
  if (tier === 'none') status = 'not_required';
  else if (!check.note_count) status = 'empty';
  else status = missing.length ? 'missing' : 'ok';
  return { tier, required, missing, filled, status };
}

export function buildSpenderRows(
  spend: ReturnType<typeof spendByFan>, lifetime: Map<string, number>, checks: Map<string, NotesCheck>,
  fields: NotesField[], targets: Pick<Targets, 'notes_min_spend' | 'notes_big_spend'>,
): SpenderRow[] {
  return spend.map(s => {
    // Gesamtausgaben mindestens so hoch wie im Zeitraum (Summen-View kann kurz hinterherhinken).
    const life = Math.max(lifetime.get(s.key) ?? 0, s.spent);
    const c = checks.get(s.key);
    const n = notesStatus(life, c, fields, targets);
    return { ...s, lifetime: life, ...n, noteCount: c?.note_count ?? null, checkedAt: c?.checked_at ?? null };
  });
}

/** To-do „Notes“: Pflicht, aber leer oder unvollständig. */
export const needsNotes = (r: Pick<SpenderRow, 'status'>) => r.status === 'missing' || r.status === 'empty';

/** Kennzahlen: wie viele Fans Notizen brauchen und wie viele davon vollständig sind (ungeprüfte zählen nicht mit). */
export function notesSummary(rows: SpenderRow[]) {
  const required = rows.filter(r => r.tier !== 'none');
  const checked = required.filter(r => r.status !== 'unchecked');
  const ok = checked.filter(r => r.status === 'ok').length;
  return { required: required.length, checked: checked.length, ok, open: checked.length - ok, unchecked: required.length - checked.length,
    pct: checked.length ? Math.round((ok / checked.length) * 100) : null };
}

/** Bester Spender je Creator (Reihenfolge der Creator-Liste). */
export function topPerCreator(rows: SpenderRow[], creatorIds: number[]) {
  return creatorIds.map(id => ({ id, top: rows.find(r => r.om_account_id === id) ?? null, count: rows.filter(r => r.om_account_id === id).length,
    total: round2(rows.filter(r => r.om_account_id === id).reduce((a, r) => a + r.spent, 0)) }));
}
