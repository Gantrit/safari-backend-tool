import 'server-only';

// Telegram Bot API. Der Token steht in der URL: Fehlertexte dürfen die Adresse deshalb nie enthalten.
export const telegramToken = () => process.env.TELEGRAM_BOT_TOKEN?.trim() || null;

export class TelegramError extends Error {
  constructor(message: string, readonly code: number | null, readonly retryAfter: number | null = null) { super(message); }
}

export async function telegram<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  const token = telegramToken();
  if (!token) throw new TelegramError('TELEGRAM_BOT_TOKEN is not set', null);
  const base = process.env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org';
  let body: { ok?: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } };
  try {
    const res = await fetch(`${base}/bot${token}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params), cache: 'no-store', signal: AbortSignal.timeout(10_000),
    });
    body = await res.json();
  } catch {
    throw new TelegramError('Telegram is not reachable', null);
  }
  if (!body.ok) throw new TelegramError(body.description ?? 'Telegram error', body.error_code ?? null, body.parameters?.retry_after ?? null);
  return body.result as T;
}

export type BotInfo = { username: string };
export type WebhookInfo = { url: string; last_error_message?: string };

export const sendMessage = (chatId: number, text: string, extra: Record<string, unknown> = {}) =>
  telegram<{ message_id: number }>('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra });
export const editMessage = (chatId: number, messageId: number, text: string, keyboard?: object) =>
  telegram('editMessageText', { chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(keyboard ? { reply_markup: keyboard } : {}) });
