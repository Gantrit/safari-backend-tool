'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getTeamMember } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { sendMessage, telegramToken } from '@/lib/telegram-api';
import { parseKinds, webhookSecret } from '@/lib/telegram-bot';
import { registerWebhook } from '@/lib/telegram';

export type TelegramResult = { ok: boolean; code: 'saved' | 'activated' | 'tested' | 'disconnected' | 'forbidden' | 'failed'; detail?: string } | null;

async function asAdmin(run: () => Promise<NonNullable<TelegramResult>['code']>): Promise<TelegramResult> {
  const me = await getTeamMember();
  if ('error' in me || me.role !== 'admin') return { ok: false, code: 'forbidden' };
  try {
    const code = await run();
    revalidatePath('/settings');
    return { ok: true, code };
  } catch (e) {
    return { ok: false, code: 'failed', detail: e instanceof Error ? e.message : String(e) };
  }
}

/** Adresse der Live-Seite; Vorschau-Deployments sollen den Bot nicht auf sich umleiten. */
async function origin() {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (host) return `https://${host}`;
  const h = await headers();
  return `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`;
}

export async function activateBot(): Promise<TelegramResult> {
  return asAdmin(async () => {
    const token = telegramToken();
    if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set');
    await registerWebhook(await origin(), webhookSecret(token));
    return 'activated';
  });
}

export async function updateChat(_prev: TelegramResult, form: FormData): Promise<TelegramResult> {
  return asAdmin(async () => {
    const chatId = Number(form.get('chat_id'));
    if (!Number.isSafeInteger(chatId) || chatId === 0) throw new Error('chat_id');
    const op = form.get('op');
    if (op === 'test') {
      await sendMessage(chatId, '👋 Test from the Safari backend tool. Alerts will arrive here.');
      return 'tested';
    }
    const now = new Date().toISOString();
    // Trennen löscht nichts: Protokoll und Auswahl bleiben, „/connect“ schaltet den Chat wieder ein.
    const patch = op === 'disconnect' ? { active: false, updated_at: now } : { kinds: parseKinds(form.getAll('kinds')), updated_at: now };
    const { error } = await createAdminClient().from('bt_telegram_chats').update(patch).eq('chat_id', chatId);
    if (error) throw new Error(error.message);
    return op === 'disconnect' ? 'disconnected' : 'saved';
  });
}
