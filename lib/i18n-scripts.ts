// Texte für das Scripts-Modul (Englisch Hauptsprache, Deutsch Übersetzung).
import type { Lang } from './i18n.ts';
import type { Category, EntryKind, ScriptError, ScriptLang, StepKind } from './scripts.ts';

export type Tab = 'scripts' | EntryKind;

const en = {
  title: 'Scripts', intro: 'Sales scripts, replies to objections, the playbook and a word check for your texts.',
  tabs: { scripts: 'Scripts', reply: 'Replies', guide: 'Playbook', word: 'Word check' } as Record<Tab, string>,
  categories: { welcome: 'Welcome', sales: 'Sales', reactivation: 'Reactivation', custom: 'Customs' } as Record<Category, string>,
  steps: { text: 'Text', free: 'Free', ppv: 'PPV', aftercare: 'Aftercare' } as Record<StepKind, string>,
  languages: { en: 'English', de: 'German' } as Record<ScriptLang, string>,
  all: 'All', allCreators: 'All creators', forAll: 'For all creators', search: 'Search', searchBtn: 'Search', clear: 'Clear',
  fanName: 'Fan name', fanNamePh: 'fills in {name}', copy: 'Copy', copied: 'Copied', copyFailed: 'Copy failed, please select the text.',
  setting: 'Setting', media: 'Media', ladder: (n: number, total: string) => `${n} PPV${n === 1 ? '' : 's'} · ${total} in total`, noPpv: 'No PPV',
  flagged: (words: string) => `On the word list: ${words}`,
  none: { scripts: 'No scripts here yet.', reply: 'No replies here yet.', guide: 'The playbook is empty.', word: 'The word list is empty.' } as Record<Tab, string>,
  noMatch: 'Nothing matches this filter.',
  check: { label: 'Paste a text before you send it', ok: 'No word from the list found.', hint: 'Compares with the list below. It does not know the full OnlyFans rules, so keep thinking for yourself.', list: 'Word list' },
  edit: {
    addScript: 'New script', add: { reply: 'New reply', guide: 'New chapter', word: 'New word' } as Record<EntryKind, string>,
    change: 'Edit', hide: 'Hide', show: 'Show again', hidden: 'hidden', save: 'Save', saving: 'Saving…', cancel: 'Cancel',
    title: 'Title', category: 'Category', creator: 'Creator', language: 'Language', sort: 'Order', setting: 'Setting (place, outfit, props)',
    step: (n: number) => `Step ${n}`, kind: 'Type', message: 'Message to the fan', media: 'Media / shot list', duration: 'Length', price: 'Price ($)',
    addStep: 'Add step', removeStep: 'Remove', up: 'Move up', down: 'Move down', nameHint: 'Write {name} where the fan’s name belongs.',
    entryTitle: { reply: 'Situation', guide: 'Chapter', word: 'Word or phrase' } as Record<EntryKind, string>,
    entryBody: { reply: 'Replies (empty line between two versions)', guide: 'Text', word: 'Note (optional)' } as Record<EntryKind, string>,
    invalidEntry: 'Please fill in the title and the text.',
    errors: { title: 'The title is missing.', steps: 'A script needs 1 to 40 steps with a message or media.', price: 'Every PPV needs a price between $0.01 and $1,000.', invalid: 'Please check the fields.' } as Record<ScriptError, string>,
  },
};

const de: typeof en = {
  title: 'Scripts', intro: 'Verkaufs-Scripts, Antworten auf Einwände, der Leitfaden und ein Wort-Check für eure Texte.',
  tabs: { scripts: 'Scripts', reply: 'Antworten', guide: 'Leitfaden', word: 'Wort-Check' },
  categories: { welcome: 'Welcome', sales: 'Verkauf', reactivation: 'Reaktivierung', custom: 'Customs' },
  steps: { text: 'Text', free: 'Gratis', ppv: 'PPV', aftercare: 'Aftercare' },
  languages: { en: 'Englisch', de: 'Deutsch' },
  all: 'Alle', allCreators: 'Alle Creator', forAll: 'Für alle Creator', search: 'Suche', searchBtn: 'Suchen', clear: 'Zurücksetzen',
  fanName: 'Name des Fans', fanNamePh: 'ersetzt {name}', copy: 'Kopieren', copied: 'Kopiert', copyFailed: 'Kopieren ging nicht, bitte den Text markieren.',
  setting: 'Setting', media: 'Medien', ladder: (n, total) => `${n} PPV${n === 1 ? '' : 's'} · ${total} insgesamt`, noPpv: 'Kein PPV',
  flagged: words => `Auf der Wortliste: ${words}`,
  none: { scripts: 'Hier gibt es noch keine Scripts.', reply: 'Hier gibt es noch keine Antworten.', guide: 'Der Leitfaden ist leer.', word: 'Die Wortliste ist leer.' },
  noMatch: 'Zu diesem Filter passt nichts.',
  check: { label: 'Text vor dem Senden einfügen', ok: 'Kein Wort von der Liste gefunden.', hint: 'Vergleicht mit der Liste unten. Die vollständigen OnlyFans-Regeln kennt der Check nicht, also bitte weiter mitdenken.', list: 'Wortliste' },
  edit: {
    addScript: 'Neues Script', add: { reply: 'Neue Antwort', guide: 'Neues Kapitel', word: 'Neues Wort' },
    change: 'Bearbeiten', hide: 'Ausblenden', show: 'Wieder zeigen', hidden: 'ausgeblendet', save: 'Speichern', saving: 'Speichert…', cancel: 'Abbrechen',
    title: 'Titel', category: 'Kategorie', creator: 'Creator', language: 'Sprache', sort: 'Reihenfolge', setting: 'Setting (Ort, Outfit, Requisiten)',
    step: n => `Schritt ${n}`, kind: 'Typ', message: 'Nachricht an den Fan', media: 'Medien / Shotlist', duration: 'Länge', price: 'Preis ($)',
    addStep: 'Schritt hinzufügen', removeStep: 'Entfernen', up: 'Nach oben', down: 'Nach unten', nameHint: '{name} schreiben, wo der Name des Fans stehen soll.',
    entryTitle: { reply: 'Situation', guide: 'Kapitel', word: 'Wort oder Wortgruppe' },
    entryBody: { reply: 'Antworten (Leerzeile zwischen zwei Versionen)', guide: 'Text', word: 'Hinweis (optional)' },
    invalidEntry: 'Bitte Titel und Text ausfüllen.',
    errors: { title: 'Der Titel fehlt.', steps: 'Ein Script braucht 1 bis 40 Schritte mit Nachricht oder Medien.', price: 'Jeder PPV braucht einen Preis zwischen 0,01 $ und 1.000 $.', invalid: 'Bitte die Felder prüfen.' },
  },
};

export const scriptsDict = (lang: Lang) => (lang === 'de' ? de : en);
