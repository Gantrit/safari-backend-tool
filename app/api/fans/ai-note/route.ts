import { NextResponse } from 'next/server';
import { getTeamMember } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { parseFanRef } from '@/lib/fan-notes';
import { createAiNote } from '@/lib/notes-store';
import { AiNotConfigured, AiRefused } from '@/lib/ai-notes';

// Bis zu 3 Chat-Seiten (1 Anfrage/Sekunde je Creator) plus KI-Antwort.
export const maxDuration = 120;

// KI-Zusammenfassung eines Fan-Chats erzeugen und speichern. Für alle Team-Mitglieder (Chatter brauchen sie beim Arbeiten).
export async function POST(request: Request) {
  const member = await getTeamMember();
  if ('error' in member) return NextResponse.json({ error: member.error }, { status: member.status });
  const body = await request.json().catch(() => ({})) as { account?: unknown; fan?: unknown };
  const ref = parseFanRef(body.account, body.fan);
  if (!ref) return NextResponse.json({ error: 'account and fan required' }, { status: 400 });
  try {
    const note = await createAiNote(createAdminClient(), ref.account, ref.fan, member.email);
    return NextResponse.json({ note });
  } catch (error) {
    if (error instanceof AiNotConfigured) return NextResponse.json({ error: error.message, code: 'not_configured' }, { status: 503 });
    if (error instanceof AiRefused) return NextResponse.json({ error: error.message, code: 'refused' }, { status: 422 });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Summary failed' }, { status: 502 });
  }
}
