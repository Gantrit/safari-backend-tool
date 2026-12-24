// Texte für Checklisten und Shift Reports (Englisch Hauptsprache, Deutsch Übersetzung).
import type { Lang } from './i18n.ts';
import type { Audience, Section } from './checklists.ts';
import { shiftHours, type NumberField, type TextField } from './shift-reports.ts';

const en = {
  check: {
    title: 'Checklists', intro: 'Tick off the day: three checks per shift (start, middle, end) plus everything that is due once.',
    dayStart: (h: string) => `A new day starts with shift 1 at ${h}:00 (Berlin).`,
    lists: { manager: 'Manager list', chatter: 'Chatter list' } as Record<Audience, string>,
    sections: { start: 'Start of shift', mid: 'Middle of shift', end: 'End of shift', once: 'Once a day' } as Record<Section, string>,
    prevDay: 'Day before', nextDay: 'Day after', today: 'Today', goTo: 'Go to day',
    progress: (d: number, t: number) => `${d} of ${t} done`, doneBy: (who: string) => `by ${who}`,
    empty: 'This list has no items yet.', emptyAdmin: 'This list has no items yet. Add the first one under “Edit list”.', future: 'You can tick items off once the day has started.',
    failed: 'Not saved, please try again.',
    stats: 'Numbers per chatter', statsHint: 'From OnlyMonsters for this day, for the stat check. No target values on purpose.', noStats: 'No chatter numbers for this day yet.',
    statCols: { chatter: 'Chatter', response: 'Avg response', sales: 'Sales', unlock: 'PPV unlock rate', ppv: 'PPVs unlocked / sent' },
    team: 'Chatters on this day', teamCols: { person: 'Person', done: 'Done', last: 'Last tick' },
    edit: { title: 'Edit list', add: 'Add item', itemTitle: 'Item', titleDe: 'German text (optional)', sections: 'When', perChatter: 'Tick off per chatter', sort: 'Order', save: 'Save', saving: 'Saving…', cancel: 'Cancel', change: 'Edit', hide: 'Hide', show: 'Show again', hidden: 'hidden', hint: 'Hidden items disappear from new days. Days where they were ticked keep them.', invalid: 'Text and at least one time are required.' },
  },
  report: {
    title: 'Shift Reports', intro: 'One report per creator and shift. Leave a number empty if you do not know it.',
    own: 'You see your own reports.', add: 'New report', edit: 'Edit', del: 'Delete', confirmDel: 'Delete this report?', save: 'Save report', saving: 'Saving…', saved: 'Report saved', cancel: 'Cancel',
    shift: (n: string | number, day: string) => `Shift ${n} (${shiftHours(Number(n), day)})`, allShifts: 'All shifts', allCreators: 'All creators',
    fields: { day: 'Date', shift: 'Shift', creator_slug: 'Model', gross: 'Gross texting & tips ($)', net: 'Net ($)', mm_replies: 'Mass message replies', chat_engagements: 'Chat engagements', ppvs_sent: 'PPVs sent', ppvs_unlocked: 'PPVs unlocked', needs: 'What we need', buyers: 'Buyers', notes: 'Other notes' } as Record<NumberField | TextField | 'day' | 'shift' | 'creator_slug', string>,
    ph: { needs: 'e.g. more content, new voice notes', buyers: 'Which subs bought?', notes: 'What should the next shift know?' } as Record<TextField, string>,
    netHint: 'Empty = 80 % of gross', dayHint: 'Shift times are Berlin time. Shift 1 counts for the day it ends.',
    choose: 'Choose…',
    invalid: (f: string) => `Please check: ${f}`,
    errors: { exists: 'You already wrote a report for this day, shift and model. Edit it below.', ppvs_unlocked: 'PPVs unlocked cannot be more than PPVs sent.', net: 'Net cannot be more than gross.', day: 'The date is missing or in the future.' } as Record<string, string>,
    kpis: { reports: 'Reports', gross: 'Gross', net: 'Net', rate: 'PPV unlock rate', ppv: 'PPVs unlocked / sent', replies: 'MM replies', engagements: 'Chat engagements' },
    by: { creator_slug: 'By model', shift: 'By shift', created_by: 'By person' }, person: 'Person',
    list: 'Reports', none: 'No reports in this range.', needsTitle: 'What we need', writtenBy: (who: string) => `by ${who}`,
    footnote: 'Numbers as written in the reports, not checked against OnlyMonsters. A field nobody filled in shows “—”.',
  },
};

const de: typeof en = {
  check: {
    title: 'Checklisten', intro: 'Den Tag abhaken: drei Checks pro Schicht (Start, Mitte, Ende) und alles, was einmal am Tag anfällt.',
    dayStart: h => `Ein neuer Tag beginnt mit Shift 1 um ${h} Uhr (Berlin).`,
    lists: { manager: 'Manager-Liste', chatter: 'Chatter-Liste' },
    sections: { start: 'Schichtbeginn', mid: 'Schichtmitte', end: 'Schichtende', once: 'Einmal am Tag' },
    prevDay: 'Tag davor', nextDay: 'Tag danach', today: 'Heute', goTo: 'Zum Tag',
    progress: (d, t) => `${d} von ${t} erledigt`, doneBy: who => `von ${who}`,
    empty: 'Diese Liste hat noch keine Punkte.', emptyAdmin: 'Diese Liste hat noch keine Punkte. Den ersten unter „Liste bearbeiten“ anlegen.', future: 'Abhaken geht, sobald der Tag begonnen hat.',
    failed: 'Nicht gespeichert, bitte noch einmal versuchen.',
    stats: 'Zahlen pro Chatter', statsHint: 'Aus OnlyMonsters für diesen Tag, für den Stat-Check. Bewusst ohne Zielwerte.', noStats: 'Für diesen Tag gibt es noch keine Chatter-Zahlen.',
    statCols: { chatter: 'Chatter', response: 'Ø Antwortzeit', sales: 'Umsatz', unlock: 'PPV-Unlock-Rate', ppv: 'PPVs gekauft / gesendet' },
    team: 'Chatter an diesem Tag', teamCols: { person: 'Person', done: 'Erledigt', last: 'Letzter Haken' },
    edit: { title: 'Liste bearbeiten', add: 'Punkt hinzufügen', itemTitle: 'Punkt', titleDe: 'Deutscher Text (optional)', sections: 'Wann', perChatter: 'Pro Chatter abhaken', sort: 'Reihenfolge', save: 'Speichern', saving: 'Speichert…', cancel: 'Abbrechen', change: 'Bearbeiten', hide: 'Ausblenden', show: 'Wieder zeigen', hidden: 'ausgeblendet', hint: 'Ausgeblendete Punkte fehlen an neuen Tagen. Tage, an denen sie abgehakt wurden, behalten sie.', invalid: 'Text und mindestens ein Zeitpunkt sind nötig.' },
  },
  report: {
    title: 'Shift Reports', intro: 'Ein Report pro Creator und Shift. Unbekannte Zahlen einfach leer lassen.',
    own: 'Du siehst deine eigenen Reports.', add: 'Neuer Report', edit: 'Bearbeiten', del: 'Löschen', confirmDel: 'Diesen Report löschen?', save: 'Report speichern', saving: 'Speichert…', saved: 'Report gespeichert', cancel: 'Abbrechen',
    shift: (n, day) => `Shift ${n} (${shiftHours(Number(n), day)})`, allShifts: 'Alle Shifts', allCreators: 'Alle Creator',
    fields: { day: 'Datum', shift: 'Shift', creator_slug: 'Model', gross: 'Gross Texting & Tips ($)', net: 'Net ($)', mm_replies: 'Mass-Message-Antworten', chat_engagements: 'Chat Engagements', ppvs_sent: 'PPVs gesendet', ppvs_unlocked: 'PPVs gekauft', needs: 'Was wir brauchen', buyers: 'Käufer', notes: 'Weitere Notizen' },
    ph: { needs: 'z. B. mehr Content, neue Audios', buyers: 'Welche Subs haben gekauft?', notes: 'Was muss die nächste Schicht wissen?' },
    netHint: 'Leer = 80 % von Gross', dayHint: 'Schichtzeiten in Berliner Zeit. Shift 1 zählt zu dem Tag, an dem sie endet.',
    choose: 'Auswählen…',
    invalid: f => `Bitte prüfen: ${f}`,
    errors: { exists: 'Für diesen Tag, Shift und dieses Model gibt es schon einen Report von dir. Bitte unten bearbeiten.', ppvs_unlocked: 'Gekaufte PPVs können nicht mehr sein als gesendete.', net: 'Net kann nicht höher sein als Gross.', day: 'Das Datum fehlt oder liegt in der Zukunft.' },
    kpis: { reports: 'Reports', gross: 'Gross', net: 'Net', rate: 'PPV-Unlock-Rate', ppv: 'PPVs gekauft / gesendet', replies: 'MM-Antworten', engagements: 'Chat Engagements' },
    by: { creator_slug: 'Nach Model', shift: 'Nach Shift', created_by: 'Nach Person' }, person: 'Person',
    list: 'Reports', none: 'Keine Reports in diesem Zeitraum.', needsTitle: 'Was wir brauchen', writtenBy: who => `von ${who}`,
    footnote: 'Zahlen wie in den Reports eingetragen, nicht mit OnlyMonsters abgeglichen. Felder, die niemand ausgefüllt hat, zeigen „—“.',
  },
};

export const shiftDict = (lang: Lang) => (lang === 'de' ? de : en);
