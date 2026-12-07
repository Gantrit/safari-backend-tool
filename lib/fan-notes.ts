// Reine Logik für Notizen (ohne Datenbank/Netz, damit testbar):
// Chat als Text für die KI, Felder der KI-Zusammenfassung, Notiz-Text aus Feldern.
import type { OmMessage } from './welcome.ts';
import type { NotesField } from './targets.ts';

/** Felder, die jede KI-Zusammenfassung zusätzlich zur Notiz-Vorlage hat (wie OM AI Notes im Format „Fields“). */
export const EXTRA_AI_FIELDS = [
  { label: 'Spending', hint: 'what and how much the fan bought or tipped, price sensitivity' },
  { label: 'Promises & open topics', hint: 'anything we or the fan promised, unanswered questions, pending requests' },
  { label: 'Next topics', hint: '2-3 concrete ideas for the next message' },
  { label: 'Avoid', hint: 'topics, tone or content the fan dislikes' },
];

export type AiField = { label: string; value: string };

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

/** OnlyFans-Text kommt als HTML: Tags weg, Entities auflösen, Leerraum zusammenziehen. */
export function plainText(html: string | null | undefined) {
  return (html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, m => ENTITIES[m] ?? m)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const stamp = (iso: string) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '?';
  // Zeiten für die KI in Berlin-Zeit, wie überall im Tool.
  return new Date(t).toLocaleString('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
};

/**
 * Chat als Text, älteste Nachricht zuerst. Mass Messages und Auto-Messages sind markiert,
 * PPVs mit Preis und ob gekauft. Leere Nachrichten ohne Medien fallen weg.
 */
export function chatTranscript(messages: OmMessage[], maxChars = 60_000) {
  const sorted = [...messages].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const lines: string[] = [];
  for (const m of sorted) {
    const text = plainText(m.text).slice(0, 1000);
    const media = m.media_count ? `[${m.media_count} media]` : '';
    if (!text && !media) continue;
    let who = m.is_sent_by_me ? 'Creator' : 'Fan';
    const type = m.sender?.type;
    if (m.is_sent_by_me && type === 'mass_message') who = 'Creator (mass message)';
    else if (m.is_sent_by_me && type === 'am') who = 'Creator (auto message)';
    const price = Number(m.price);
    // Ob ein PPV gekauft wurde, liefert der Chat nicht verlässlich: nur den Preis zeigen.
    const ppv = Number.isFinite(price) && price > 0 ? ` [PPV $${price}]` : '';
    lines.push(`[${stamp(m.created_at)}] ${who}: ${[text, media].filter(Boolean).join(' ')}${ppv}`);
  }
  // Zu lang: die neuesten Nachrichten behalten.
  let out = lines.join('\n');
  if (out.length > maxChars) out = '…\n' + out.slice(out.length - maxChars).replace(/^[^\n]*\n/, '');
  return { text: out, count: lines.length };
}

/** Felder der Zusammenfassung: Notiz-Vorlage aus Settings, dann die festen Zusatzfelder (ohne Doppelte). */
export function aiFieldList(template: NotesField[]) {
  const seen = new Set<string>();
  const out: { label: string; hint: string }[] = [];
  for (const f of template) {
    const k = f.name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ label: f.name, hint: f.synonyms.slice(1).join(', ') });
  }
  for (const f of EXTRA_AI_FIELDS) if (!seen.has(f.label.toLowerCase())) { seen.add(f.label.toLowerCase()); out.push(f); }
  return out;
}

/** Antwort der KI auf die erwarteten Felder abbilden: Reihenfolge der Liste, fehlende Felder leer (Anzeige „—“). */
export function normalizeFields(expected: { label: string }[], got: AiField[]): AiField[] {
  const byLabel = new Map(got.map(f => [f.label.trim().toLowerCase(), (f.value ?? '').trim()]));
  return expected.map(e => {
    const v = byLabel.get(e.label.toLowerCase()) ?? '';
    return { label: e.label, value: /^(unknown|n\/a|none|-|—)$/i.test(v) ? '' : v };
  });
}

/**
 * Notiz-Text „Feld: Wert“ je Zeile, dann die Zusammenfassung. Leere Felder als „—“.
 * Gleiches Format wie die Notiz-Vorlage, damit checkNotes es erkennt und es sich in OM einfügen lässt.
 */
export function noteText(summary: string, fields: AiField[]) {
  const lines = fields.map(f => `${f.label}: ${f.value || '—'}`);
  return [...lines, '', summary.trim()].join('\n').trim();
}

/** Eingaben einer Anfrage prüfen: OM-Account-ID und OnlyFans-Fan-ID. */
export function parseFanRef(account: unknown, fan: unknown) {
  const a = Number(account);
  const f = String(fan ?? '');
  if (!Number.isInteger(a) || a <= 0 || !/^[1-9]\d{0,14}$/.test(f)) return null;
  return { account: a, fan: f };
}
