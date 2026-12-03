'use client';

// Zeigt Zeitpunkte in der Zeitzone des jeweiligen Geräts (Chatter in Manila, Management in Berlin).
export function LocalTime({ iso, withDate = false }: { iso: string | null; withDate?: boolean }) {
  if (!iso) return <span className="muted">—</span>;
  const date = new Date(iso);
  const text = date.toLocaleString('de-DE', withDate
    ? { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' });
  return <time dateTime={iso} title={date.toLocaleString('de-DE')} suppressHydrationWarning>{text}</time>;
}

export function Ago({ iso, now }: { iso: string | null; now: number }) {
  if (!iso) return <span className="muted">—</span>;
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  const text = minutes < 60 ? `vor ${minutes} Min.` : minutes < 48 * 60 ? `vor ${Math.round(minutes / 60)} Std.` : `vor ${Math.round(minutes / 1440)} Tagen`;
  return <span suppressHydrationWarning title={new Date(iso).toLocaleString('de-DE')}>{text}</span>;
}
