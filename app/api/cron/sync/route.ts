import { NextResponse } from 'next/server';
import { runSync } from '@/lib/sync';

export const maxDuration = 300;

// Vercel Cron: täglicher Abgleich der letzten 3 Tage (fängt verpasste Webhooks auf).
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Nicht erlaubt' }, { status: 401 });
  }
  try {
    const result = await runSync('cron', 3);
    return NextResponse.json(result, { status: result.status === 'partial' ? 207 : 200 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Sync fehlgeschlagen' }, { status: 500 });
  }
}
