import { NextResponse } from 'next/server';
import { syncWelcome } from '@/lib/sync';

export const maxDuration = 300;

// Vercel Cron (alle 4 Stunden, ein Eintrag je Uhrzeit): Welcome-Status neuer Subs. Nicht um 3 Uhr UTC, dann läuft der volle Abgleich.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Nicht erlaubt' }, { status: 401 });
  }
  try {
    return NextResponse.json(await syncWelcome(250_000));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Welcome-Check fehlgeschlagen' }, { status: 500 });
  }
}
