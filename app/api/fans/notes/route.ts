import { NextResponse } from 'next/server';
import { FAN_PAGES, guard } from '@/lib/api-guard';
import { getFanNotes } from '@/lib/om';
import { createAdminClient } from '@/lib/supabase/server';
import { saveNotesCheck, saveOmNotes } from '@/lib/notes-store';

// Notizen eines Fans aus OnlyMonsters, nur mit Recht auf eine Seite, die Fans zeigt; liest OM nur und kopiert die Notizen nach bt_fan_notes.
export async function GET(request: Request) {
  const g = await guard(FAN_PAGES);
  if (g.res) return g.res;
  const url = new URL(request.url);
  const account = Number(url.searchParams.get('account'));
  const fan = url.searchParams.get('fan') ?? '';
  if (!Number.isInteger(account) || account <= 0 || !/^\d{1,19}$/.test(fan)) {
    return NextResponse.json({ error: 'account und fan erforderlich' }, { status: 400 });
  }
  try {
    const notes = await getFanNotes(account, fan);
    // Gleich mitsammeln (Fehler beim Speichern ändern die Anzeige nicht).
    // Vorlagen-Prüfung gleich aktualisieren (Top Spenders, Alerts → Notes).
    const db = createAdminClient();
    await saveOmNotes(db, account, fan, notes).then(() => saveNotesCheck(db, account, fan, notes)).catch(() => undefined);
    return NextResponse.json({ notes });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Notizen nicht abrufbar' }, { status: 502 });
  }
}
