// Texte für Top Spenders (Englisch Hauptsprache, Deutsch Übersetzung).
import type { Lang } from './i18n.ts';
import type { NotesStatus } from './spenders.ts';

const en = {
  title: 'Top Spenders',
  intro: 'Who spent the most, per creator, and whether their OnlyMonsters fan notes are filled in. Times in Berlin time.',
  synced: (at: string) => `Purchases updated ${at}`,
  syncing: 'Checking OnlyMonsters for new purchases and notes in the background. Reload in a minute.',
  kpis: { spenders: 'Spenders', revenue: 'Spent (PPV + tips)', needNotes: 'Need notes', complete: 'Notes complete', open: 'Notes missing' },
  completeOf: (ok: number, n: number) => `${ok} of ${n}`,
  perCreator: 'Top spender per creator',
  noBuyers: 'No purchases',
  buyers: (n: number) => (n === 1 ? '1 spender' : `${n} spenders`),
  filter: { all: 'All', missing: 'Notes to do', ok: 'Notes complete' } as Record<'all' | 'missing' | 'ok', string>,
  cols: { n: '#', fan: 'Fan', creator: 'Creator', spent: 'Spent in range', lifetime: 'All time', last: 'Last purchase', notes: 'Notes', chatter: 'Last chatter' },
  split: (sales: string, tips: string) => `PPV ${sales} · tips ${tips}`,
  status: { ok: 'Complete', missing: 'Incomplete', empty: 'No notes', unchecked: 'Not checked yet', not_required: 'Not required' } as Record<NotesStatus, string>,
  missingFields: (list: string) => `Missing: ${list}`,
  tier: { base: (v: string) => `from ${v}`, big: (v: string) => `big spender, from ${v}` },
  notes: (n: number) => (n === 1 ? '1 note in OM' : `${n} notes in OM`),
  none: 'No purchases in this range.',
  noneFilter: 'No fans in this filter.',
  footnote: (min: string, big: string) => `Spent = PPV, posts and tips (subscriptions not counted). Notes are required from ${min} spent in total, more fields from ${big}. `
    + 'Checked against the notes template under Settings: a field counts when an OnlyMonsters fan note has a line like “Name: Mike”, or a note titled with the field. Last chatter = who last wrote to the fan as a chatter in OnlyMonsters.',
};

const de: typeof en = {
  title: 'Top-Spender',
  intro: 'Wer am meisten ausgegeben hat, je Creator, und ob seine Fan-Notizen in OnlyMonsters ausgefüllt sind. Zeiten in Berliner Zeit.',
  synced: (at: string) => `Käufe aktualisiert ${at}`,
  syncing: 'Neue Käufe und Notizen werden im Hintergrund aus OnlyMonsters geholt. In einer Minute neu laden.',
  kpis: { spenders: 'Spender', revenue: 'Ausgaben (PPV + Trinkgeld)', needNotes: 'Brauchen Notizen', complete: 'Notizen vollständig', open: 'Notizen fehlen' },
  completeOf: (ok: number, n: number) => `${ok} von ${n}`,
  perCreator: 'Top-Spender je Creator',
  noBuyers: 'Keine Käufe',
  buyers: (n: number) => (n === 1 ? '1 Spender' : `${n} Spender`),
  filter: { all: 'Alle', missing: 'Notizen offen', ok: 'Notizen vollständig' },
  cols: { n: '#', fan: 'Fan', creator: 'Creator', spent: 'Ausgaben im Zeitraum', lifetime: 'Gesamt', last: 'Letzter Kauf', notes: 'Notizen', chatter: 'Letzter Chatter' },
  split: (sales: string, tips: string) => `PPV ${sales} · Trinkgeld ${tips}`,
  status: { ok: 'Vollständig', missing: 'Unvollständig', empty: 'Keine Notizen', unchecked: 'Noch nicht geprüft', not_required: 'Nicht nötig' },
  missingFields: (list: string) => `Fehlt: ${list}`,
  tier: { base: (v: string) => `ab ${v}`, big: (v: string) => `Big Spender, ab ${v}` },
  notes: (n: number) => (n === 1 ? '1 Notiz in OM' : `${n} Notizen in OM`),
  none: 'Keine Käufe in diesem Zeitraum.',
  noneFilter: 'Keine Fans in diesem Filter.',
  footnote: (min: string, big: string) => `Ausgaben = PPV, Posts und Trinkgeld (ohne Abos). Notizen sind ab ${min} Gesamtausgaben Pflicht, ab ${big} mehr Felder. `
    + 'Geprüft gegen die Notiz-Vorlage unter Einstellungen: Ein Feld zählt, wenn eine OnlyMonsters-Fan-Notiz eine Zeile wie „Name: Mike“ hat oder eine Notiz mit dem Feldnamen als Titel. Letzter Chatter = wer dem Fan zuletzt als Chatter in OnlyMonsters schrieb.',
};

export const spendersDict = (lang: Lang) => (lang === 'de' ? de : en);
