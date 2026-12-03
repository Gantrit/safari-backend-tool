import { NextResponse } from 'next/server';
import { getTeamMember } from '@/lib/auth';
import { runSync } from '@/lib/sync';

export const maxDuration = 300;

// Button "Jetzt aktualisieren": jedes Team-Mitglied darf die letzten 2 Tage neu laden.
export async function POST() {
  const member = await getTeamMember();
  if ('error' in member) return NextResponse.json({ error: member.error }, { status: member.status });
  try {
    const result = await runSync('manual', 2);
    return NextResponse.json(result, { status: result.status === 'partial' ? 207 : 200 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Sync fehlgeschlagen' }, { status: 500 });
  }
}
