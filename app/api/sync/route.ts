import { after, NextResponse } from 'next/server';
import { getTeamMember } from '@/lib/auth';
import { runSync } from '@/lib/sync';

export const maxDuration = 300;

// Button "Jetzt aktualisieren": Umsatz, Subs und Chatter-Zahlen der letzten 2 Tage sofort,
// die langsame Welcome-Prüfung (1 Chat-Abruf pro Sekunde und Creator) läuft nach der Antwort weiter.
export async function POST() {
  const member = await getTeamMember();
  if ('error' in member) return NextResponse.json({ error: member.error }, { status: member.status });
  try {
    const result = await runSync('manual', 2, task => after(task));
    return NextResponse.json(result, { status: result.status === 'partial' ? 207 : 200 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Sync failed' }, { status: 500 });
  }
}
