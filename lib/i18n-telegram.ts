// Texte für Settings → Telegram bot (Englisch Hauptsprache, Deutsch Übersetzung).
import type { Lang } from './i18n.ts';
import type { TelegramKind } from './telegram-bot.ts';

const en = {
  title: 'Telegram bot',
  intro: 'Sends alerts to the team group. In the group, “Done” clears an alert here too, and /note saves a fan note.',
  noToken: 'Not set up yet: the bot has no token.',
  steps: [
    'In Telegram, open @BotFather, send /newbot and pick a name. You get a token.',
    'In Vercel → safari-backend-tool → Settings → Environment Variables, add TELEGRAM_BOT_TOKEN with this token and redeploy. Never post the token in a chat.',
    'Come back here and click “Activate bot”.',
  ],
  badToken: (e: string) => `Telegram does not accept the bot: ${e}`,
  activate: 'Activate bot', reactivate: 'Activate again',
  notActive: (bot: string) => `Token found for @${bot}. Click “Activate bot” so it can receive messages.`,
  active: (bot: string) => `@${bot} is active.`,
  lastError: (e: string) => `Telegram reports a delivery problem: ${e}`,
  connectTitle: 'Connect a group',
  connect: (bot: string) => `Add @${bot} to the group, then send this message there (valid for about 30 minutes, reload for a new one):`,
  omLive: 'OnlyMonsters sends chat messages live.',
  omOff: 'No live chat messages from OnlyMonsters in the last 2 hours. Without its webhook the bot cannot tell who is waiting (events: chat.message, fans.ppv.purchased, fans.tip.received, fans.subscription.new_subscriber).',
  chats: 'Connected groups', noChats: 'No group connected yet.', unnamed: 'Unnamed chat',
  connectedBy: (n: string) => `connected by ${n}`,
  kinds: { waiting: 'Fan is waiting', purchase: 'PPV bought / tip', new_sub: 'New sub' } as Record<TelegramKind, string>,
  save: 'Save', test: 'Send test', disconnect: 'Disconnect',
  results: { saved: 'Saved.', activated: 'Bot is active.', tested: 'Test message sent.', disconnected: 'Disconnected.', forbidden: 'Admins only.', failed: 'Did not work:' },
};
type Dict = typeof en;

const de: Dict = {
  title: 'Telegram-Bot',
  intro: 'Schickt Meldungen in die Team-Gruppe. „Done“ in der Gruppe erledigt den Alarm auch hier, /note speichert eine Fan-Notiz.',
  noToken: 'Noch nicht eingerichtet: Der Bot hat keinen Token.',
  steps: [
    'In Telegram @BotFather öffnen, /newbot schicken und einen Namen wählen. Du bekommst einen Token.',
    'In Vercel → safari-backend-tool → Settings → Environment Variables TELEGRAM_BOT_TOKEN mit diesem Token anlegen und neu deployen. Den Token nie in einen Chat schreiben.',
    'Hierher zurückkommen und „Bot aktivieren“ klicken.',
  ],
  badToken: e => `Telegram nimmt den Bot nicht an: ${e}`,
  activate: 'Bot aktivieren', reactivate: 'Neu aktivieren',
  notActive: bot => `Token für @${bot} gefunden. Klick „Bot aktivieren“, damit er Nachrichten empfängt.`,
  active: bot => `@${bot} ist aktiv.`,
  lastError: e => `Telegram meldet ein Zustellproblem: ${e}`,
  connectTitle: 'Gruppe verbinden',
  connect: bot => `Füge @${bot} zur Gruppe hinzu und schick dort diese Nachricht (gilt etwa 30 Minuten, neu laden für eine neue):`,
  omLive: 'OnlyMonsters schickt Chat-Nachrichten live.',
  omOff: 'Seit 2 Stunden keine Live-Chat-Nachrichten von OnlyMonsters. Ohne den Webhook weiß der Bot nicht, wer wartet (Events: chat.message, fans.ppv.purchased, fans.tip.received, fans.subscription.new_subscriber).',
  chats: 'Verbundene Gruppen', noChats: 'Noch keine Gruppe verbunden.', unnamed: 'Chat ohne Namen',
  connectedBy: n => `verbunden von ${n}`,
  kinds: { waiting: 'Fan wartet', purchase: 'PPV gekauft / Trinkgeld', new_sub: 'Neuer Sub' },
  save: 'Speichern', test: 'Test senden', disconnect: 'Trennen',
  results: { saved: 'Gespeichert.', activated: 'Bot ist aktiv.', tested: 'Testnachricht gesendet.', disconnected: 'Getrennt.', forbidden: 'Nur für Admins.', failed: 'Hat nicht geklappt:' },
};

export const telegramDict = (lang: Lang): Dict => (lang === 'de' ? de : en);
