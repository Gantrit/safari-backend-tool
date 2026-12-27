import { NextResponse } from 'next/server';
import { syncFanNames } from '@/lib/fan-names';

export const maxDuration = 300;

// Vercel Cron (mehrmals täglich): Namen, die die Chatter ihren Fans in OnlyMonsters geben. 1 Abruf pro Sekunde und Creator.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Nicht erlaubt' }, { status: 401 });
  }
  try {
    return NextResponse.json(await syncFanNames(250_000));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Abgleich der Fan-Namen fehlgeschlagen' }, { status: 500 });
  }
}
