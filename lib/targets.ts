// Zielwerte (Mindest-/Höchstwerte) für Insights und Alarme. Admins ändern sie unter Settings,
// gespeichert in bt_settings (key "targets"). Reine Logik ohne Datenbank, damit sie getestet werden kann.
// Standardwerte: von Tan genannte Werte (Welcome 30 %, Mass-Message 3 %, Antwort < 1 Min., PPV-Follow-up 5 Min.,
// Trial → Kauf 5 von 100); alle anderen sind Startwerte, bis Tan eigene vorgibt.

export type TargetKey =
  | 'welcome_reply_rate_min' | 'welcome_missing_max' | 'welcome_alert_after_min' | 'followup_after_seen_min'
  | 'mass_view_rate_min' | 'mass_purchase_rate_min'
  | 'trial_buy_rate_min' | 'trial_buy_days'
  | 'response_time_max_sec' | 'ppv_sent_per_shift_min' | 'ppv_buy_rate_min'
  | 'fan_wait_alert_min' | 'ppv_followup_min'
  | 'whale_min_spend' | 'big_spender_min' | 'low_spender_max' | 'whale_no_ppv_days'
  | 'notes_complete_min' | 'notes_min_spend' | 'notes_big_spend';

export type TargetUnit = 'pct' | 'count' | 'min' | 'sec' | 'usd' | 'days';
export type TargetDef = { key: TargetKey; group: 'welcome' | 'messages' | 'newsubs' | 'chatter' | 'alerts' | 'fans' | 'notes'; unit: TargetUnit; def: number; min: number; max: number; fromTan: boolean };

export const TARGET_DEFS: TargetDef[] = [
  { key: 'welcome_reply_rate_min', group: 'welcome', unit: 'pct', def: 30, min: 0, max: 100, fromTan: true },
  { key: 'welcome_missing_max', group: 'welcome', unit: 'count', def: 0, min: 0, max: 1000, fromTan: false },
  { key: 'welcome_alert_after_min', group: 'welcome', unit: 'min', def: 15, min: 1, max: 1440, fromTan: false },
  { key: 'followup_after_seen_min', group: 'welcome', unit: 'min', def: 60, min: 1, max: 2880, fromTan: false },
  { key: 'mass_view_rate_min', group: 'messages', unit: 'pct', def: 3, min: 0, max: 100, fromTan: true },
  { key: 'mass_purchase_rate_min', group: 'messages', unit: 'pct', def: 0.5, min: 0, max: 100, fromTan: false },
  { key: 'trial_buy_rate_min', group: 'newsubs', unit: 'pct', def: 5, min: 0, max: 100, fromTan: true },
  { key: 'trial_buy_days', group: 'newsubs', unit: 'days', def: 7, min: 1, max: 60, fromTan: false },
  { key: 'response_time_max_sec', group: 'chatter', unit: 'sec', def: 60, min: 5, max: 3600, fromTan: true },
  { key: 'ppv_sent_per_shift_min', group: 'chatter', unit: 'count', def: 10, min: 0, max: 500, fromTan: false },
  { key: 'ppv_buy_rate_min', group: 'chatter', unit: 'pct', def: 20, min: 0, max: 100, fromTan: false },
  { key: 'fan_wait_alert_min', group: 'alerts', unit: 'min', def: 5, min: 1, max: 1440, fromTan: false },
  { key: 'ppv_followup_min', group: 'alerts', unit: 'min', def: 5, min: 1, max: 1440, fromTan: true },
  { key: 'whale_min_spend', group: 'fans', unit: 'usd', def: 500, min: 1, max: 100000, fromTan: false },
  { key: 'big_spender_min', group: 'fans', unit: 'usd', def: 100, min: 1, max: 100000, fromTan: false },
  { key: 'low_spender_max', group: 'fans', unit: 'usd', def: 10, min: 0, max: 100000, fromTan: false },
  { key: 'whale_no_ppv_days', group: 'fans', unit: 'days', def: 30, min: 1, max: 365, fromTan: false },
  { key: 'notes_complete_min', group: 'notes', unit: 'pct', def: 100, min: 0, max: 100, fromTan: true },
  // Tan 16.12.: ab $20 müssen Notizen da sein (Name, Wohnort, Alter, Likes, Vorlieben), ab $100 mehr.
  { key: 'notes_min_spend', group: 'notes', unit: 'usd', def: 20, min: 0, max: 100000, fromTan: true },
  { key: 'notes_big_spend', group: 'notes', unit: 'usd', def: 100, min: 0, max: 100000, fromTan: true },
];

export type Targets = Record<TargetKey, number>;

export const DEFAULT_TARGETS = Object.fromEntries(TARGET_DEFS.map(d => [d.key, d.def])) as Targets;

/** Gespeicherte Werte über die Standardwerte legen; Unsinn (keine Zahl, außerhalb der Grenzen) fällt auf den Standard zurück. */
export function mergeTargets(saved: unknown): Targets {
  const out = { ...DEFAULT_TARGETS };
  if (!saved || typeof saved !== 'object') return out;
  for (const d of TARGET_DEFS) {
    const v = Number((saved as Record<string, unknown>)[d.key]);
    if ((saved as Record<string, unknown>)[d.key] !== null && (saved as Record<string, unknown>)[d.key] !== '' && Number.isFinite(v) && v >= d.min && v <= d.max) out[d.key] = v;
  }
  return out;
}

/** Formulareingaben prüfen. Liefert die Werte oder die Liste der fehlerhaften Felder. */
export function parseTargetForm(input: Record<string, unknown>): { targets: Targets } | { invalid: TargetKey[] } {
  const invalid: TargetKey[] = [];
  const targets = { ...DEFAULT_TARGETS };
  for (const d of TARGET_DEFS) {
    const raw = String(input[d.key] ?? '').trim().replace(',', '.');
    const v = Number(raw);
    if (raw === '' || !Number.isFinite(v) || v < d.min || v > d.max) invalid.push(d.key);
    else targets[d.key] = v;
  }
  return invalid.length ? { invalid } : { targets };
}

// ---------- Notes-Vorlage ----------
// Eine Zeile pro Feld, Synonyme mit „/“ getrennt; die erste Bezeichnung ist der Feldname.
// „+“ am Zeilenanfang: Pflichtfeld erst für große Spender (ab notes_big_spend), sonst ab notes_min_spend.
export const DEFAULT_NOTES_TEMPLATE = [
  'Name',
  'Age / Alter',
  'Location / From / Wohnort / Herkunft / Country / Lives',
  'Likes / Interests / Hobbies / Mag',
  'Preferences / Vorlieben / Bevorzugt / Kinks / Turn ons',
  '+ Job / Work / Beruf',
  '+ Relationship / Status / Beziehung',
];

export type NotesField = { name: string; synonyms: string[]; big?: boolean };

export function parseNotesTemplate(lines: unknown): NotesField[] {
  const list = Array.isArray(lines) ? lines : typeof lines === 'string' ? lines.split('\n') : DEFAULT_NOTES_TEMPLATE;
  const fields = list
    .map(l => {
      const raw = String(l).trim();
      const big = raw.startsWith('+');
      return { big, parts: raw.replace(/^\+\s*/, '').split('/').map(s => s.trim()).filter(Boolean) };
    })
    .filter(x => x.parts.length > 0)
    .slice(0, 30)
    .map(({ big, parts }) => ({ name: parts[0].slice(0, 40), synonyms: parts.map(x => x.slice(0, 40)), ...(big ? { big: true } : {}) }));
  return fields.length ? fields : parseNotesTemplate(DEFAULT_NOTES_TEMPLATE);
}

/** Vorlage zurück in Textzeilen (Settings-Textfeld, Speichern). */
export const templateLines = (fields: NotesField[]) => fields.map(f => `${f.big ? '+ ' : ''}${f.synonyms.join(' / ')}`);

export type NotesTier = 'none' | 'base' | 'big';

/** Welche Felder für einen Fan Pflicht sind: unter notes_min_spend keine, ab notes_big_spend alle, dazwischen die ohne „+“. */
export function notesTier(spent: number, t: Pick<Targets, 'notes_min_spend' | 'notes_big_spend'>): NotesTier {
  if (spent >= t.notes_big_spend) return 'big';
  if (spent >= t.notes_min_spend && spent > 0) return 'base';
  return 'none';
}
export const requiredFields = (fields: NotesField[], tier: NotesTier) =>
  tier === 'none' ? [] : fields.filter(f => tier === 'big' || !f.big).map(f => f.name);

/** OnlyMonsters liefert Notizen als HTML (<p>, <li>): in Zeilen umwandeln, damit „Feld: Wert“ erkannt wird. */
export function noteToText(html: string | null | undefined) {
  return (html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/(p|div|li|h[1-6]|ul|ol|tr)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Welche Felder der Vorlage in den OnlyMonsters-Notizen eines Fans ausgefüllt sind.
 * Ein Feld zählt, wenn eine Zeile „Feld: Wert“ (auch „-“ oder „=“) mit nicht leerem Wert vorkommt,
 * oder eine Notiz mit dem Feldnamen als Titel einen Text hat.
 */
export function checkNotes(notes: { title?: string | null; note?: string | null }[], fields: NotesField[]) {
  const filled: string[] = [];
  const missing: string[] = [];
  for (const f of fields) {
    const alt = f.synonyms.map(escapeRe).join('|');
    // Wert „—“ oder „-“ zählt als leer (so schreibt die KI-Zusammenfassung fehlende Felder).
    // Nur Leerzeichen nach dem Trenner: „Job:“ ohne Wert darf nicht die nächste Zeile als Wert nehmen.
    const line = new RegExp(`(^|\\n)[ \\t]*[-*•]?[ \\t]*(${alt})[ \\t]*[:=\\-–][ \\t]*(?![—–-][ \\t]*(\\n|$))[^\\s]`, 'i');
    const title = new RegExp(`^\\s*(${alt})\\s*:?\\s*$`, 'i');
    const ok = notes.some(n => {
      const body = noteToText(n.note);
      const head = noteToText(n.title);
      return line.test(body) || line.test(head) || (title.test(head) && body.length > 0);
    });
    (ok ? filled : missing).push(f.name);
  }
  return { filled, missing, complete: missing.length === 0 };
}
