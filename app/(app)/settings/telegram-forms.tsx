'use client';

import { useActionState } from 'react';
import type { Lang } from '@/lib/i18n';
import { telegramDict } from '@/lib/i18n-telegram';
import { activateBot, updateChat, type TelegramResult } from './telegram-actions';

// Eigene Liste statt Import aus lib/telegram-bot (nutzt node:crypto, gehört nicht in den Browser).
const KINDS = ['waiting', 'purchase', 'new_sub'] as const;
export type ChatRow = { chat_id: number; title: string; kinds: string[]; connected_by: string | null };

function Result({ lang, state }: { lang: Lang; state: TelegramResult }) {
  if (!state) return null;
  return <span className={state.ok ? 'ok-text small' : 'danger-text small'} role="status">{telegramDict(lang).results[state.code]} {state.detail ?? ''}</span>;
}

export function ActivateBot({ lang, active }: { lang: Lang; active: boolean }) {
  const L = telegramDict(lang);
  const [state, action, pending] = useActionState<TelegramResult>(activateBot, null);
  return <form action={action} className="row-actions" style={{ marginTop: 8 }}>
    <button className={active ? 'btn small' : 'btn primary'} disabled={pending}>{pending ? '…' : active ? L.reactivate : L.activate}</button>
    <Result lang={lang} state={state} />
  </form>;
}

export function TelegramChat({ lang, chat }: { lang: Lang; chat: ChatRow }) {
  const L = telegramDict(lang);
  const [state, action, pending] = useActionState<TelegramResult, FormData>(updateChat, null);
  const name = chat.title || L.unnamed;
  return <form action={action} aria-label={name} key={chat.kinds.join()} style={{ marginTop: 12 }}>
    <input type="hidden" name="chat_id" value={chat.chat_id} />
    <strong>{name}</strong>{chat.connected_by && <span className="muted small"> · {L.connectedBy(chat.connected_by)}</span>}
    <div className="page-picks" style={{ margin: '8px 0' }}>
      {KINDS.map(k => <label key={k} className="check"><input type="checkbox" name="kinds" value={k} defaultChecked={chat.kinds.includes(k)} />{L.kinds[k]}</label>)}
    </div>
    <div className="row-actions">
      <button className="btn small primary" name="op" value="save" disabled={pending}>{L.save}</button>
      <button className="btn small" name="op" value="test" disabled={pending}>{L.test}</button>
      <button className="btn small" name="op" value="disconnect" disabled={pending}>{L.disconnect}</button>
      <Result lang={lang} state={state} />
    </div>
  </form>;
}
