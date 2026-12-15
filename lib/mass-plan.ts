// Mass-Message-Plan: reine Logik ohne Datenbank (getestet in tests/mass-plan.test.ts).
// Regeln aus Tans Backend-Übersicht (15.12.2026): 3 MMs pro Creator und Tag, Mo–So; Typ Audio / Bild + Text / Video + Text
// oder Eyecatcher (nur Bild, nur Audio, „HEYYY“, GIF, Emoji); Instruction konkret (Outfit, Ort, Ablauf, Tageszeit), bei Videos Länge.
// Plan der kommenden Woche geht sonntags raus (Nina donnerstags), Marian erstellt, Tan gibt frei.

export const MM_PER_DAY = 3;
export const KINDS = ['audio', 'picture', 'video', 'eyecatcher'] as const;
export type Kind = (typeof KINDS)[number];
export const TIMES = ['morning', 'midday', 'evening'] as const;
export type TimeOfDay = (typeof TIMES)[number];
export const SLOT_STATUSES = ['planned', 'ready', 'sent', 'skipped'] as const;
export type SlotStatus = (typeof SLOT_STATUSES)[number];
export const WEEK_STATUSES = ['draft', 'submitted', 'approved', 'changes'] as const;
export type WeekStatus = (typeof WEEK_STATUSES)[number];

export const isKind = (v: unknown): v is Kind => (KINDS as readonly unknown[]).includes(v);
export const isTime = (v: unknown): v is TimeOfDay => (TIMES as readonly unknown[]).includes(v);
export const isSlotStatus = (v: unknown): v is SlotStatus => (SLOT_STATUSES as readonly unknown[]).includes(v);

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (v: unknown): v is string => typeof v === 'string' && DAY_RE.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));

export function addDays(day: string, n: number) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
}
/** Montag der Woche eines Tages. */
export function mondayOf(day: string) {
  const wd = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(day, -wd);
}
export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

/** Frist für den Plan einer Woche: der letzte Wochentag `dueDow` (0 = Sonntag … 6 = Samstag) vor dem Montag. */
export function planDueDay(monday: string, dueDow: number) {
  for (let i = 1; i <= 7; i++) {
    const d = addDays(monday, -i);
    if (new Date(`${d}T12:00:00Z`).getUTCDay() === dueDow) return d;
  }
  return addDays(monday, -1);
}

export type Slot = {
  id?: string; creator_slug: string; day: string; slot: number; kind: Kind; text: string; instruction: string;
  duration: string | null; time_of_day: TimeOfDay | null; price: number | null; status: SlotStatus;
  om_account_id: number | null; om_mass_id: string | null;
};

export type SentMass = {
  om_account_id: number; kind: 'mass' | 'priority'; id: string; text: string | null; created_at: string; price_gross: number | null;
  sent: number | null; viewed: number | null; replied: number | null; purchased: number | null; purchased_gross: number | null;
};

/** Text zum Vergleichen: klein, ohne Emojis/Satzzeichen, Leerzeichen zusammengefasst. */
export function normalizeText(s: string | null | undefined) {
  return (s ?? '').normalize('NFKD').toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Ähnlichkeit 0…1 zweier Texte (gleich = 1, enthält = 0.9, sonst Wortüberschneidung). */
export function similarity(a: string | null | undefined, b: string | null | undefined) {
  const x = normalizeText(a), y = normalizeText(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if ((x.length >= 4 && y.includes(x)) || (y.length >= 4 && x.includes(y))) return 0.9;
  const wx = new Set(x.split(' ')), wy = new Set(y.split(' '));
  let common = 0;
  for (const w of wx) if (wy.has(w)) common++;
  return common / Math.max(wx.size, wy.size);
}

const massKey = (m: { om_account_id: number; id: string }) => `${m.om_account_id}:${m.id}`;

/**
 * Ordnet geplante MMs den in OnlyMonsters gesendeten zu.
 * 1. Manuelle Verknüpfung (om_account_id + om_mass_id) gilt immer.
 * 2. Sonst: gleicher Creator, gleicher Berliner Tag, Text-Ähnlichkeit ≥ 0.5; beste Paare zuerst, jede OM-Nachricht nur einmal.
 * `dayOf` rechnet created_at in den Berliner Kalendertag um.
 */
export function matchSent(slots: Slot[], sent: SentMass[], accountsOf: (slug: string) => number[], dayOf: (iso: string) => string) {
  const out = new Map<string, { mass: SentMass; auto: boolean }>();
  const byKey = new Map(sent.map(m => [massKey(m), m]));
  const used = new Set<string>();
  const slotKey = (s: Slot) => `${s.creator_slug}|${s.day}|${s.slot}`;
  for (const s of slots) {
    if (s.om_account_id == null || !s.om_mass_id) continue;
    const m = byKey.get(`${s.om_account_id}:${s.om_mass_id}`);
    if (m) { out.set(slotKey(s), { mass: m, auto: false }); used.add(massKey(m)); }
  }
  const pairs: { s: Slot; m: SentMass; score: number }[] = [];
  for (const s of slots) {
    if (out.has(slotKey(s)) || s.status === 'skipped' || !normalizeText(s.text)) continue;
    const accounts = new Set(accountsOf(s.creator_slug));
    for (const m of sent) {
      if (!accounts.has(m.om_account_id) || dayOf(m.created_at) !== s.day) continue;
      const score = similarity(s.text, m.text);
      if (score >= 0.5) pairs.push({ s, m, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score || a.s.slot - b.s.slot);
  for (const p of pairs) {
    const k = slotKey(p.s);
    if (out.has(k) || used.has(massKey(p.m))) continue;
    out.set(k, { mass: p.m, auto: true });
    used.add(massKey(p.m));
  }
  return out;
}

export type WeekTotals = { planned: number; target: number; ready: number; sent: number; matched: number; delivered: number; viewed: number; viewBase: number; bought: number; revenue: number };

/** Kennzahlen einer Woche: geplant von 21, fertig, gesendet, und die OM-Zahlen der zugeordneten Nachrichten. */
export function weekTotals(slots: Slot[], matches: Map<string, { mass: SentMass }>, days = 7): WeekTotals {
  const t: WeekTotals = { planned: 0, target: days * MM_PER_DAY, ready: 0, sent: 0, matched: 0, delivered: 0, viewed: 0, viewBase: 0, bought: 0, revenue: 0 };
  for (const s of slots) {
    if (s.status === 'skipped') continue;
    if (s.slot <= MM_PER_DAY && (normalizeText(s.text) || s.instruction.trim() || s.kind === 'eyecatcher')) t.planned++;
    const m = matches.get(`${s.creator_slug}|${s.day}|${s.slot}`)?.mass;
    if (s.status === 'ready') t.ready++;
    if (s.status === 'sent' || m) t.sent++;
    if (!m) continue;
    t.matched++;
    t.delivered += Number(m.sent) || 0;
    if (m.viewed != null) { t.viewed += Number(m.viewed) || 0; t.viewBase += Number(m.sent) || 0; }
    t.bought += Number(m.purchased) || 0;
    t.revenue += Number(m.purchased_gross) || 0;
  }
  t.planned = Math.min(t.planned, t.target);
  return t;
}

// ---------- Import aus Google Sheets (kopieren und einfügen) ----------

const WEEKDAYS: Record<string, number> = {
  mo: 0, mon: 0, monday: 0, montag: 0, di: 1, tue: 1, tues: 1, tuesday: 1, dienstag: 1, mi: 2, wed: 2, wednesday: 2, mittwoch: 2,
  do: 3, thu: 3, thur: 3, thurs: 3, thursday: 3, donnerstag: 3, fr: 4, fri: 4, friday: 4, freitag: 4,
  sa: 5, sat: 5, saturday: 5, samstag: 5, so: 6, sun: 6, sunday: 6, sonntag: 6,
};

const HEADERS: Record<string, string[]> = {
  day: ['date', 'datum', 'day', 'tag', 'wochentag', 'weekday'],
  slot: ['#', 'nr', 'no', 'nummer', 'number', 'slot', 'mm', 'mm nr'],
  kind: ['type', 'typ', 'art', 'format', 'media', 'medien'],
  text: ['text', 'caption', 'message', 'nachricht', 'mm text'],
  instruction: ['instruction', 'instructions', 'anweisung', 'anweisungen', 'instruktion', 'content', 'inhalt'],
  duration: ['duration', 'dauer', 'länge', 'laenge', 'length', 'sek', 'sec'],
  time: ['time', 'tageszeit', 'zeit', 'time of day', 'uhrzeit'],
  price: ['price', 'preis', 'ppv', '$'],
};

export function parseKind(v: string): Kind {
  const s = v.toLowerCase();
  if (/eye|gif|emoji|only|nur/.test(s)) return 'eyecatcher';
  if (/video|vid\b|clip/.test(s)) return 'video';
  if (/audio|voice|sprach/.test(s)) return 'audio';
  return 'picture';
}

export function parseTime(v: string): TimeOfDay | null {
  const s = v.toLowerCase();
  if (/abend|evening|night|nacht|pm\b/.test(s)) return 'evening';
  if (/mittag|midday|noon|nachmittag|afternoon/.test(s)) return 'midday';
  if (/morgen|morning|früh|frueh|am\b/.test(s)) return 'morning';
  return null;
}

/** Zeile in Zellen: Tabulator (Google Sheets), sonst Semikolon oder Komma (CSV mit Anführungszeichen). */
function splitRows(input: string): string[][] {
  const text = input.replace(/\r\n?/g, '\n');
  const firstLine = text.split('\n')[0] ?? '';
  const sep = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows.map(r => r.map(c => c.trim())).filter(r => r.some(Boolean));
}

/** „15.12.2026“, „15.12.“, „2026-12-15“, „Mon“, „Montag 15.12.“ → Tag der gewählten Woche. */
export function parseDayCell(v: string, monday: string): string | null {
  const s = v.trim().toLowerCase();
  if (!s) return null;
  const iso = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return isDay(iso[0]) ? iso[0] : null;
  const de = s.match(/(\d{1,2})\.(\d{1,2})\.?(\d{2,4})?/) ?? s.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  if (de) {
    const year = de[3] ? (de[3].length === 2 ? `20${de[3]}` : de[3]) : null;
    const days = weekDays(monday);
    const md = `${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}`;
    const hit = days.find(d => d.slice(5) === md && (!year || d.startsWith(year)));
    if (hit) return hit;
    if (year) { const d = `${year}-${md}`; return isDay(d) ? d : null; }
    return null;
  }
  const word = s.match(/[a-zäöü]+/)?.[0];
  if (word && word in WEEKDAYS) return addDays(monday, WEEKDAYS[word]);
  return null;
}

export type ImportRow = { day: string; slot: number; kind: Kind; text: string; instruction: string; duration: string | null; time_of_day: TimeOfDay | null; price: number | null };
export type ImportResult = { rows: ImportRow[]; skipped: number; warnings: string[] };

/**
 * Liest einen kopierten Bereich aus Google Sheets (oder CSV). Erste Zeile mit erkannten Spaltennamen = Kopf;
 * ohne Kopf gilt die Reihenfolge Tag, #, Typ, Text, Instruction. Ein leerer Tag übernimmt den Tag der Zeile davor,
 * fehlende Nummern zählen je Tag hoch. Nur Tage der gewählten Woche werden übernommen.
 */
export function parseSheetPaste(input: string, monday: string): ImportResult {
  const all = splitRows(input);
  const warnings: string[] = [];
  if (!all.length) return { rows: [], skipped: 0, warnings: ['empty'] };
  const find = (cells: string[]) => {
    const map: Partial<Record<keyof typeof HEADERS, number>> = {};
    cells.forEach((c, i) => {
      const n = c.toLowerCase().replace(/[:.]/g, '').trim();
      for (const [k, names] of Object.entries(HEADERS)) if (map[k as keyof typeof HEADERS] === undefined && names.includes(n)) map[k as keyof typeof HEADERS] = i;
    });
    return map;
  };
  let col = find(all[0]);
  let data = all;
  if (Object.keys(col).length >= 2) data = all.slice(1);
  else col = { day: 0, slot: 1, kind: 2, text: 3, instruction: 4, duration: 5, time: 6 };
  const week = new Set(weekDays(monday));
  const rows: ImportRow[] = [];
  const nextSlot = new Map<string, number>();
  let lastDay: string | null = null;
  let skipped = 0;
  const get = (r: string[], k: keyof typeof HEADERS) => (col[k] === undefined ? '' : r[col[k]!] ?? '');
  for (const r of data) {
    const dayCell = get(r, 'day');
    const day: string | null = dayCell ? parseDayCell(dayCell, monday) : lastDay;
    if (dayCell && day) lastDay = day;
    const text = get(r, 'text');
    const instruction = get(r, 'instruction');
    const kindCell = get(r, 'kind');
    if (!text && !instruction && !kindCell) { skipped++; continue; }
    if (!day || !week.has(day)) { skipped++; continue; }
    const slotCell = Number(get(r, 'slot').replace(/[^\d]/g, ''));
    const slot = Number.isInteger(slotCell) && slotCell >= 1 && slotCell <= 6 ? slotCell : (nextSlot.get(day) ?? 1);
    nextSlot.set(day, Math.max(nextSlot.get(day) ?? 1, slot + 1));
    const priceCell = get(r, 'price').replace(',', '.').replace(/[^\d.]/g, '');
    const price = priceCell ? Number(priceCell) : null;
    const durationCell = get(r, 'duration') || (instruction.match(/\b\d{1,3}\s*(?:-\s*\d{1,3}\s*)?(?:sek|sec|s)\b\.?/i)?.[0] ?? '');
    rows.push({
      day, slot, kind: kindCell ? parseKind(kindCell) : 'picture',
      text: text.slice(0, 2000), instruction: instruction.slice(0, 4000),
      duration: durationCell ? durationCell.slice(0, 40) : null,
      time_of_day: parseTime(get(r, 'time') || instruction),
      price: price != null && Number.isFinite(price) && price > 0 ? price : null,
    });
  }
  // Doppelte Tag+Nummer: die spätere Zeile gewinnt.
  const unique = new Map(rows.map(r => [`${r.day}|${r.slot}`, r]));
  if (unique.size < rows.length) warnings.push('duplicates');
  return { rows: [...unique.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.slot - b.slot)), skipped, warnings };
}

/** Prüft eine Zeile aus dem Formular / Import (Server). */
export function cleanSlotInput(v: Record<string, unknown>) {
  const day = v.day, slot = Number(v.slot);
  if (!isDay(day) || !Number.isInteger(slot) || slot < 1 || slot > 6) return null;
  const str = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
  const price = v.price === '' || v.price == null ? null : Number(v.price);
  return {
    day, slot,
    kind: isKind(v.kind) ? v.kind : 'picture' as Kind,
    text: str(v.text, 2000),
    instruction: str(v.instruction, 4000),
    duration: str(v.duration, 40) || null,
    time_of_day: isTime(v.time_of_day) ? v.time_of_day : null,
    price: price != null && Number.isFinite(price) && price >= 0 && price <= 1000 ? price : null,
    status: isSlotStatus(v.status) ? v.status : 'planned' as SlotStatus,
  };
}

/** Nächster Wochenstatus: wer darf was. Admin gibt frei oder fordert Änderungen; alle können einreichen und zurückziehen. */
export function nextWeekStatus(current: WeekStatus, action: string, isAdmin: boolean): WeekStatus | null {
  if (action === 'submit' && (current === 'draft' || current === 'changes')) return 'submitted';
  if (action === 'reopen' && current !== 'draft' && (isAdmin || current === 'submitted')) return 'draft';
  if (!isAdmin) return null;
  if (action === 'approve' && current !== 'approved') return 'approved';
  if (action === 'changes' && current !== 'changes') return 'changes';
  return null;
}
