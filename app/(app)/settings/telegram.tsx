import type { SupabaseClient } from '@supabase/supabase-js';
import type { Lang } from '@/lib/i18n';
import { telegramDict } from '@/lib/i18n-telegram';
import { requestTime } from '@/lib/data';
import { CHAT_LIVE_KEY } from '@/lib/telegram';
import { telegram, telegramToken, type BotInfo, type WebhookInfo } from '@/lib/telegram-api';
import { connectCode } from '@/lib/telegram-bot';
import { ActivateBot, TelegramChat, type ChatRow } from './telegram-forms';

type BotState = { off: true } | { error: string } | { username: string; active: boolean; lastError: string | null };

async function botState(): Promise<BotState> {
  if (!telegramToken()) return { off: true };
  try {
    const [me, hook] = await Promise.all([telegram<BotInfo>('getMe'), telegram<WebhookInfo>('getWebhookInfo')]);
    return { username: me.username, active: hook.url.endsWith('/api/webhooks/telegram'), lastError: hook.last_error_message ?? null };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

// Settings → Telegram bot: Schritt für Schritt vom fehlenden Token bis zur verbundenen Gruppe. Nur auf der Admin-Seite eingebunden.
export async function TelegramSettings({ db, lang }: { db: SupabaseClient; lang: Lang }) {
  const L = telegramDict(lang);
  const now = requestTime();
  const [bot, chatsRes, live] = await Promise.all([
    botState(),
    db.from('bt_telegram_chats').select('chat_id, title, kinds, connected_by').eq('active', true).order('connected_at'),
    db.from('bt_sync_state').select('value').eq('key', CHAT_LIVE_KEY).maybeSingle(),
  ]);
  const chats = (chatsRes.data ?? []) as ChatRow[];
  const omLive = now - (Date.parse((live.data?.value as { at?: string } | undefined)?.at ?? '') || 0) < 2 * 3600_000;

  return <section className="card" id="telegram">
    <h2>{L.title}</h2>
    <p className="muted small">{L.intro}</p>
    {'off' in bot ? <>
      <p>{L.noToken}</p>
      <ol className="how-list">{L.steps.map(s => <li key={s} className="small">{s}</li>)}</ol>
    </> : 'error' in bot ? <p className="danger-text">{L.badToken(bot.error)}</p> : <>
      <p className={bot.active ? 'ok-text' : undefined}>{bot.active ? L.active(bot.username) : L.notActive(bot.username)}</p>
      {bot.active && bot.lastError && <p className="warn-text small">{L.lastError(bot.lastError)}</p>}
      <ActivateBot lang={lang} active={bot.active} />
      {bot.active && <>
        <p className={omLive ? 'ok-text small' : 'warn-text small'}>{omLive ? L.omLive : L.omOff}</p>
        <h3>{L.connectTitle}</h3>
        <p className="small">{L.connect(bot.username)}</p>
        <p><code data-testid="telegram-code">/connect {connectCode(telegramToken()!, now)}</code></p>
        <h3>{L.chats}</h3>
        {chatsRes.error ? <p className="danger-text small">{L.results.failed} {chatsRes.error.message}</p>
          : chats.length ? chats.map(c => <TelegramChat key={c.chat_id} lang={lang} chat={c} />) : <p className="muted small">{L.noChats}</p>}
      </>}
    </>}
  </section>;
}
