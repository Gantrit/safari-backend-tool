import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { telegramToken } from '@/lib/telegram-api';
import { validWebhookSecret } from '@/lib/telegram-bot';
import { handleTelegramUpdate, type TgUpdate } from '@/lib/telegram';

export const maxDuration = 30;

// Telegram schickt hierher Befehle und Klicks auf „Done“. Angemeldet wird die Adresse unter Settings → Telegram bot.
export async function POST(request: Request) {
  const token = telegramToken();
  if (!token) return NextResponse.json({ error: 'Bot nicht konfiguriert' }, { status: 503 });
  if (!validWebhookSecret(token, request.headers.get('x-telegram-bot-api-secret-token'))) return NextResponse.json({ error: 'Nicht erlaubt' }, { status: 401 });
  let update: TgUpdate;
  try { update = await request.json() as TgUpdate; } catch { return NextResponse.json({ error: 'Ungültiges JSON' }, { status: 400 }); }
  try {
    await handleTelegramUpdate(createAdminClient(), update);
  } catch (e) {
    // Trotzdem 200: Telegram würde dieselbe Nachricht sonst immer wieder schicken (doppelte Notizen).
    console.error('telegram update', e instanceof Error ? e.message : e);
  }
  return NextResponse.json({ ok: true });
}
