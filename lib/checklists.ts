// Tägliche Checklisten: reine Logik ohne Datenbank (Tests in tests/checklists.test.ts).
// Aufbau nach Tans Backend-Übersicht (15.12.2026): 3x-Check (Start, Mitte, Ende) plus Einmal-Checks, Stat-Check pro Chatter.
// Für den Stat-Check gibt es bewusst keine Zielwerte, darum auch keine Ampel.

export const SECTIONS = ['start', 'mid', 'end', 'once'] as const;
export type Section = (typeof SECTIONS)[number];
export const AUDIENCES = ['manager', 'chatter'] as const;
export type Audience = (typeof AUDIENCES)[number];

export type ChecklistItem = {
  id: string; audience: Audience; sections: Section[]; title: string; title_de: string | null; per_chatter: boolean; sort: number; active: boolean;
};
export type Mark = { day: string; owner: string; item_id: string; section: Section; subject: string; title: string; done_by: string; done_at: string };
export type Subject = { id: string; name: string };
export type Entry = { itemId: string; section: Section; subject: string; title: string; subjectName: string | null; done: { by: string; at: string } | null };

export const isSection = (v: unknown): v is Section => (SECTIONS as readonly unknown[]).includes(v);
export const isAudience = (v: unknown): v is Audience => (AUDIENCES as readonly unknown[]).includes(v);
export const markKey = (item: string, section: string, subject: string) => `${item}|${section}|${subject}`;
export const itemTitle = (i: Pick<ChecklistItem, 'title' | 'title_de'>, lang: 'en' | 'de') => (lang === 'de' && i.title_de ? i.title_de : i.title);

/**
 * Baut die Abschnitte eines Tages. Ausgeblendete oder verschobene Punkte bleiben an Tagen sichtbar, an denen sie abgehakt wurden,
 * mit dem Wortlaut von damals.
 */
export function buildDay(items: ChecklistItem[], marks: Mark[], subjects: Subject[], lang: 'en' | 'de') {
  const byKey = new Map(marks.map(m => [markKey(m.item_id, m.section, m.subject), m]));
  const nameOf = new Map(subjects.map(s => [s.id, s.name]));
  const used = new Set<string>();
  const sections = SECTIONS.map(section => {
    const entries: Entry[] = [];
    const add = (itemId: string, title: string, subject: string) => {
      const key = markKey(itemId, section, subject);
      const m = byKey.get(key);
      used.add(key);
      entries.push({ itemId, section, subject, title, subjectName: subject ? nameOf.get(subject) ?? `#${subject}` : null, done: m ? { by: m.done_by, at: m.done_at } : null });
    };
    for (const i of [...items].filter(x => x.active && x.sections.includes(section)).sort((a, b) => a.sort - b.sort || a.title.localeCompare(b.title))) {
      if (i.per_chatter) subjects.forEach(s => add(i.id, itemTitle(i, lang), s.id));
      else add(i.id, itemTitle(i, lang), '');
    }
    for (const m of marks) if (m.section === section && !used.has(markKey(m.item_id, m.section, m.subject))) add(m.item_id, m.title, m.subject);
    return { section, entries, ...progress(entries) };
  });
  return sections.filter(s => s.entries.length > 0);
}

export function progress(entries: Pick<Entry, 'done'>[]) {
  return { done: entries.filter(e => e.done).length, total: entries.length };
}

/** Prüft das Formular „Punkt anlegen / bearbeiten“. */
export function cleanItemInput(v: Record<string, unknown>) {
  const title = typeof v.title === 'string' ? v.title.trim().slice(0, 200) : '';
  const sections = Array.isArray(v.sections) ? SECTIONS.filter(s => (v.sections as unknown[]).includes(s)) : [];
  if (!title || !sections.length || !isAudience(v.audience)) return null;
  const sort = Number(v.sort);
  return {
    audience: v.audience, sections, title,
    title_de: typeof v.title_de === 'string' ? v.title_de.trim().slice(0, 200) || null : null,
    // Pro Chatter abhaken gibt es nur auf der Manager-Liste.
    per_chatter: v.audience === 'manager' && v.per_chatter === true,
    sort: Number.isInteger(sort) && sort >= 0 && sort <= 10_000 ? sort : 100,
  };
}
