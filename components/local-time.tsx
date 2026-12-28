'use client';

import { dict, fmtStamp, type Lang } from '@/lib/i18n';
import { compactAge } from '@/lib/time';

// Zeigt Zeitpunkte in Berliner Zeit, passend zu Kalender und Schichten; der Tooltip nennt Datum und Sekunden.
export function LocalTime({ iso, withDate = false, lang = 'en' }: { iso: string | null; withDate?: boolean; lang?: Lang }) {
  if (!iso) return <span className="muted">—</span>;
  return <time dateTime={iso} title={fmtStamp(lang, iso, 'full')} suppressHydrationWarning>{fmtStamp(lang, iso, withDate ? 'short' : 'time')}</time>;
}

export function Ago({ iso, now, lang = 'en' }: { iso: string | null; now: number; lang?: Lang }) {
  if (!iso) return <span className="muted">—</span>;
  const t = dict(lang).common;
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  const text = minutes < 60 ? t.agoMin(minutes) : minutes < 48 * 60 ? t.agoHours(Math.round(minutes / 60)) : t.agoDays(Math.round(minutes / 1440));
  return <span suppressHydrationWarning title={fmtStamp(lang, iso, 'full')}>{text}</span>;
}

/** Kurzes Alter wie „2d“, „1w“, „1mo“; Tooltip mit genauem Zeitpunkt. `plus` = mindestens so alt (z. B. „3mo+“). */
export function Age({ iso, now, lang = 'en', plus = false, title }: { iso: string | null; now: number; lang?: Lang; plus?: boolean; title?: string }) {
  if (!iso) return <span className="muted">—</span>;
  const exact = fmtStamp(lang, iso, 'full');
  return <span suppressHydrationWarning className="age" title={title ? `${title} · ${exact}` : exact}>{compactAge(now - Date.parse(iso))}{plus ? '+' : ''}</span>;
}
