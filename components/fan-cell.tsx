import { ChatActions } from '@/components/chat-actions';
import { chatUrl, omChatUrl } from '@/lib/welcome';
import { fanLabel, type FanName } from '@/lib/settings-data';
import type { Creator } from '@/lib/data';
import type { Lang } from '@/lib/i18n';

// Fan-Name und Chat-Buttons (Copy chat link / Open in OnlyMonsters), gleich wie in der Fan-Liste unter New Subs.
export function FanCell({ fanId, fan, creator, lang, actions = true }: { fanId: string; fan: FanName | undefined; creator: Creator | undefined; lang: Lang; actions?: boolean }) {
  const name = fanLabel(fan, fanId);
  const link = creator ? chatUrl(creator.platform, fanId) : null;
  const omLink = creator && link ? omChatUrl(process.env.OM_CHAT_URL_TEMPLATE, { fanId, omAccountId: creator.om_account_id, platformAccountId: creator.platform_account_id, username: fan?.username ?? null }) : null;
  return <>
    <strong>{name}</strong>
    {fan?.username && `@${fan.username}` !== name && <div className="muted small">@{fan.username}</div>}
    {actions && link && <ChatActions link={link} omLink={omLink} username={fan?.username ?? null} lang={lang} />}
  </>;
}
