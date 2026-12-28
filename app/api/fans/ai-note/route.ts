import { NextResponse } from 'next/server';
import { FAN_PAGES, guard, readJson } from '@/lib/api-guard';
import { createAdminClient } from '@/lib/supabase/server';
import { parseFanRef } from '@/lib/fan-notes';
import { createAiNote } from '@/lib/notes-store';
import { AiNotConfigured, AiRefused } from '@/lib/ai-notes';

// Bis zu 3 Chat-Seiten (1 Anfrage/Sekunde je Creator) plus KI-Antwort.
export const maxDuration = 120;

// KI-Zusammenfassung eines Fan-Chats erzeugen und speichern. Für alle mit Recht auf eine Seite, die Fans zeigt.
export async function POST(request: Request) {
  const g = await guard(FAN_PAGES);
  if (g.res) return g.res;
  const body = await readJson(request) ?? {};
  const ref = parseFanRef(body.account, body.fan);
  if (!ref) return NextResponse.json({ error: 'account and fan required' }, { status: 400 });
  try {
    const note = await createAiNote(createAdminClient(), ref.account, ref.fan, g.member.email);
    return NextResponse.json({ note });
  } catch (error) {
    if (error instanceof AiNotConfigured) return NextResponse.json({ error: error.message, code: 'not_configured' }, { status: 503 });
    if (error instanceof AiRefused) return NextResponse.json({ error: error.message, code: 'refused' }, { status: 422 });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Summary failed' }, { status: 502 });
  }
}
