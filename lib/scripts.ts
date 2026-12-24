// Scripts-Modul: reine Logik ohne Datenbank (Tests in tests/scripts.test.ts).
// Ein Script ist eine Leiter: Einstieg (Text, gratis Medien), PPVs mit steigendem Preis, danach Aftercare.

export const CATEGORIES = ['welcome', 'sales', 'reactivation', 'custom'] as const;
export type Category = (typeof CATEGORIES)[number];
export const STEP_KINDS = ['text', 'free', 'ppv', 'aftercare'] as const;
export type StepKind = (typeof STEP_KINDS)[number];
export const ENTRY_KINDS = ['reply', 'guide', 'word'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
export const LANGUAGES = ['en', 'de'] as const;
export type ScriptLang = (typeof LANGUAGES)[number];

export type Step = { kind: StepKind; message: string; media: string; duration: string; price: number | null };
export type Script = {
  id: string; title: string; category: Category; creator_slug: string | null; language: ScriptLang; setting: string; steps: Step[]; sort: number; active: boolean;
};
export type Entry = { id: string; kind: EntryKind; title: string; body: string; language: ScriptLang; sort: number; active: boolean };

export const MAX_STEPS = 40;
export const MAX_PRICE = 1000;

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v);
export const isCategory = (v: unknown): v is Category => oneOf(CATEGORIES, v);
export const isEntryKind = (v: unknown): v is EntryKind => oneOf(ENTRY_KINDS, v);
export const isLanguage = (v: unknown): v is ScriptLang => oneOf(LANGUAGES, v);

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const sortOf = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 10_000 ? n : 100; };

/** Preis aus dem Formular: leer → null, „12,50“ → 12.5, unbrauchbar → undefined. */
export function parsePrice(v: unknown): number | null | undefined {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim().replace(',', '.')) : NaN;
  return Number.isFinite(n) && n > 0 && n <= MAX_PRICE ? Math.round(n * 100) / 100 : undefined;
}

export type ScriptError = 'title' | 'steps' | 'price' | 'invalid';

/** Prüft ein Script aus dem Formular. Leere Schritte fallen weg; jeder PPV braucht einen Preis, nur PPVs haben einen. */
export function cleanScriptInput(v: Record<string, unknown>): { error: ScriptError } | { value: Omit<Script, 'id' | 'active'> } {
  const title = str(v.title, 120);
  if (!title) return { error: 'title' };
  if (!isCategory(v.category) || !isLanguage(v.language) || !Array.isArray(v.steps)) return { error: 'invalid' };
  const creator = v.creator_slug == null || v.creator_slug === '' ? null : v.creator_slug;
  if (creator !== null && (typeof creator !== 'string' || !/^[a-z0-9-]{1,60}$/.test(creator))) return { error: 'invalid' };
  const steps: Step[] = [];
  for (const raw of v.steps as unknown[]) {
    if (!raw || typeof raw !== 'object') return { error: 'invalid' };
    const s = raw as Record<string, unknown>;
    if (!oneOf(STEP_KINDS, s.kind)) return { error: 'invalid' };
    const step = { kind: s.kind, message: str(s.message, 2000), media: str(s.media, 2000), duration: str(s.duration, 40), price: null as number | null };
    if (!step.message && !step.media) continue;
    if (s.kind === 'ppv') {
      const price = parsePrice(s.price);
      if (price == null) return { error: 'price' };
      step.price = price;
    }
    steps.push(step);
  }
  if (!steps.length || steps.length > MAX_STEPS) return { error: 'steps' };
  return { value: { title, category: v.category, creator_slug: creator, language: v.language, setting: str(v.setting, 2000), steps, sort: sortOf(v.sort) } };
}

/** Prüft Antwort, Leitfaden-Kapitel oder Wort. Antworten und Kapitel brauchen einen Text, bei Wörtern ist er ein optionaler Hinweis. */
export function cleanEntryInput(v: Record<string, unknown>) {
  const title = str(v.title, 200), body = str(v.body, 8000);
  if (!isEntryKind(v.kind) || !isLanguage(v.language) || !title || (v.kind !== 'word' && !body)) return null;
  if (v.kind === 'word' && !normalize(title)) return null;
  return { kind: v.kind, title, body, language: v.language, sort: sortOf(v.sort) };
}

/** PPV-Leiter eines Scripts: Anzahl, Preise und Summe, wenn ein Fan alles kauft. */
export function ladder(steps: Step[]) {
  const prices = steps.filter(s => s.kind === 'ppv').map(s => s.price ?? 0);
  return { count: prices.length, prices, total: Math.round(prices.reduce((a, b) => a + b, 0) * 100) / 100 };
}

/**
 * Setzt den Namen des Fans für {name} ein. Ohne Namen verschwindet der Platzhalter samt überflüssigem Leerzeichen und Komma,
 * damit nie „{name}“ beim Fan landet.
 */
export function fillName(text: string, name: string) {
  const n = name.trim();
  if (n) return text.replace(/\{name\}/gi, () => n);
  return text.replace(/,?[ \t]*\{name\}/gi, '').replace(/^[ \t]*[,!][ \t]*/gm, '').replace(/^[ \t]+/gm, '');
}

/** Mehrere Antwortvarianten stehen durch eine Leerzeile getrennt in einem Eintrag. */
export const variants = (body: string) => body.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);

const normalize = (s: string) => s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Sucht Wörter der Liste als ganze Wörter (auch Wortgruppen); Groß-/Kleinschreibung, Akzente und Satzzeichen sind egal. */
export function findWords<T extends Pick<Entry, 'title'>>(text: string, words: T[]): T[] {
  const hay = ` ${normalize(text)} `;
  return words.filter(w => { const n = normalize(w.title); return n !== '' && hay.includes(` ${n} `); });
}

/** Alle Texte eines Scripts, die beim Fan landen. */
export const scriptText = (s: Pick<Script, 'steps'>) => s.steps.map(x => x.message).join('\n');

/** Freitextsuche über Titel, Setting und Schritte bzw. Titel und Text. */
export function matchesQuery(q: string, parts: string[]) {
  const words = normalize(q).split(' ').filter(Boolean);
  const hay = normalize(parts.join(' '));
  return words.every(w => hay.includes(w));
}
