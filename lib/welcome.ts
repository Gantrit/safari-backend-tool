// Leitet den Welcome-Status eines neuen Subs aus den OnlyMonsters-Chatnachrichten ab.
// Live geprüft (03.12.2026): bei eigenen Nachrichten bedeutet is_new=true "Fan hat noch nicht
// gelesen" (ein Haken), is_new=false "gelesen" (zwei Haken). sender.type "am" = Auto-Message.
// is_opened war in allen Stichproben false und wird nicht als Gelesen-Signal genutzt.

export type OmMessage = {
  id: number | string;
  is_sent_by_me: boolean;
  is_new?: boolean | null;
  created_at: string;
  price?: number | null;
  text?: string | null;
  media_count?: number | null;
  sender?: { type?: string | null; user_id?: string | number | null } | null;
};

export type WelcomeStatus = 'replied' | 'seen' | 'unseen' | 'no_message';

export type WelcomeResult = {
  status: WelcomeStatus;
  welcomeSentAt: string | null;
  welcomeIsAuto: boolean | null;
  firstFanReplyAt: string | null;
  lastOutgoingAt: string | null;
  lastChatterId: number | null;
  /** Nachrichten von uns nach der Welcome-Message (Follow-ups); null ohne Welcome-Message. */
  followups: number | null;
  lastFanMsgAt: string | null;
};

export type ChatState = {
  lastFanMsgAt: string | null;
  lastOurMsgAt: string | null;
  lastPpvSentAt: string | null;
  lastPpvPrice: number | null;
  /** Letzte Nachricht eines Chatters (sender.type chatter): wer zuletzt für diesen Fan zuständig war. */
  lastChatterId: number | null;
  lastChatterAt: string | null;
  /** Letzte Nachricht stammt vom Fan: nach dem Abruf (der den Chat auf OnlyFans als gelesen markiert) wieder auf ungelesen setzen. */
  fanWroteLast: boolean;
};

/** Stand des ganzen Chats (alle abgerufenen Nachrichten, nicht nur seit dem Abo). */
export function computeChatState(messages: OmMessage[]): ChatState {
  const sorted = messages
    .filter(m => Number.isFinite(Date.parse(m.created_at)))
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const lastFan = [...sorted].reverse().find(m => !m.is_sent_by_me);
  const lastOur = [...sorted].reverse().find(m => m.is_sent_by_me);
  const lastPpv = [...sorted].reverse().find(m => m.is_sent_by_me && Number(m.price) > 0);
  const lastChatter = [...sorted].reverse().find(m => m.is_sent_by_me && m.sender?.type === 'chatter' && m.sender.user_id != null && Number.isFinite(Number(m.sender.user_id)));
  return {
    lastFanMsgAt: lastFan?.created_at ?? null,
    lastOurMsgAt: lastOur?.created_at ?? null,
    lastPpvSentAt: lastPpv?.created_at ?? null,
    lastPpvPrice: lastPpv ? Number(lastPpv.price) : null,
    lastChatterId: lastChatter ? Number(lastChatter.sender!.user_id) : null,
    lastChatterAt: lastChatter?.created_at ?? null,
    fanWroteLast: sorted.length > 0 && !sorted[sorted.length - 1].is_sent_by_me,
  };
}

// Nachrichten kurz vor dem Abo-Zeitstempel mitzählen (Uhren von OF und OM laufen nicht exakt gleich).
const CLOCK_SKEW_MS = 2 * 60 * 1000;

export function computeWelcomeStatus(subscribedAt: string, messages: OmMessage[]): WelcomeResult {
  const since = Date.parse(subscribedAt) - CLOCK_SKEW_MS;
  const relevant = messages
    .filter(m => Number.isFinite(Date.parse(m.created_at)) && Date.parse(m.created_at) >= since)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

  const outgoing = relevant.filter(m => m.is_sent_by_me);
  const incoming = relevant.filter(m => !m.is_sent_by_me);

  const welcome = outgoing.find(m => m.sender?.type === 'am') ?? outgoing[0] ?? null;
  const lastOutgoing = outgoing.at(-1) ?? null;
  const lastChatter = [...outgoing].reverse().find(m => m.sender?.type === 'chatter' && m.sender.user_id != null);
  const chatterId = lastChatter ? Number(lastChatter.sender!.user_id) : null;

  let status: WelcomeStatus;
  if (incoming.length > 0) status = 'replied';
  else if (outgoing.length === 0) status = 'no_message';
  else if (outgoing.some(m => m.is_new === false)) status = 'seen';
  else status = 'unseen';

  return {
    status,
    welcomeSentAt: welcome?.created_at ?? null,
    welcomeIsAuto: welcome ? welcome.sender?.type === 'am' : null,
    firstFanReplyAt: incoming[0]?.created_at ?? null,
    lastOutgoingAt: lastOutgoing?.created_at ?? null,
    lastChatterId: chatterId !== null && Number.isFinite(chatterId) ? chatterId : null,
    followups: welcome ? outgoing.filter(m => m !== welcome && Date.parse(m.created_at) >= Date.parse(welcome.created_at)).length : null,
    lastFanMsgAt: incoming.at(-1)?.created_at ?? null,
  };
}

export const STATUS_LABEL: Record<WelcomeStatus, string> = {
  replied: 'Beantwortet',
  seen: 'Gesehen, keine Antwort',
  unseen: 'Nicht gesehen',
  no_message: 'Keine Welcome-Message',
};

export function chatUrl(platform: string, fanId: string) {
  if (platform.toLowerCase() === 'onlyfans') return `https://onlyfans.com/my/chats/chat/${encodeURIComponent(fanId)}`;
  return null;
}

/**
 * Optionaler Link in die OnlyMonsters-App (Umgebungsvariable OM_CHAT_URL_TEMPLATE), falls OnlyMonsters
 * einen anbietet, z. B. aus „Copy Chat Link“. Platzhalter: {fan_id}, {om_account_id}, {platform_account_id}, {username}.
 */
export function omChatUrl(template: string | undefined, v: { fanId: string; omAccountId: number; platformAccountId: string; username: string | null }) {
  if (!template) return null;
  if (template.includes('{username}') && !v.username) return null;
  return template
    .replaceAll('{fan_id}', encodeURIComponent(v.fanId))
    .replaceAll('{om_account_id}', String(v.omAccountId))
    .replaceAll('{platform_account_id}', encodeURIComponent(v.platformAccountId))
    .replaceAll('{username}', encodeURIComponent(v.username ?? ''));
}
