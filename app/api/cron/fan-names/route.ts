import { NextResponse } from 'next/server';
import { syncFanNames } from '@/lib/fan-names';
import { createAdminClient } from '@/lib/supabase/server';
import { telegramSweep } from '@/lib/telegram';

export const maxDuration = 300;

// Vercel Cron (stündlich, ein Eintrag je Stunde): Namen, die die Chatter ihren Fans in OnlyMonsters geben.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Nicht erlaubt' }, { status: 401 });
  }
  // Telegram: Sicherheitsnetz für ruhige Stunden ohne Webhook. Ein Fehler hier darf die Namen nicht aufhalten.
  await telegramSweep(createAdminClient()).catch(e => console.error('telegram', e instanceof Error ? e.message : e));
  try {
    return NextResponse.json(await syncFanNames(250_000));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Abgleich der Fan-Namen fehlgeschlagen' }, { status: 500 });
  }
}
