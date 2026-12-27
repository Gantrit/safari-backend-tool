'use client';

import { useEffect, useState } from 'react';
import { dict, type Lang } from '@/lib/i18n';

const COPIED_MS = 4000;

// Chatter arbeiten in der OnlyMonsters-Browser-App. OnlyMonsters hat keinen öffentlichen Deep Link in einen Chat,
// deshalb: Chat-Link kopieren und dort per Strg/⌘+L („Open Location“) einfügen. Ist OM_CHAT_URL_TEMPLATE gesetzt,
// öffnet der Hauptbutton direkt diesen Link.
export function ChatActions({ link, omLink, username, lang }: { link: string; omLink: string | null; username: string | null; lang: Lang }) {
  const L = dict(lang).subs;
  const [state, setState] = useState<'idle' | 'link' | 'user' | 'failed'>('idle');

  // „Copied“ nach kurzer Zeit zurücksetzen; der Fehlerfall bleibt stehen, weil dort der Link zum Markieren steht.
  useEffect(() => {
    if (state !== 'link' && state !== 'user') return;
    const timer = setTimeout(() => setState('idle'), COPIED_MS);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy(text: string, what: 'link' | 'user') {
    try {
      await navigator.clipboard.writeText(text);
      setState(what);
    } catch {
      setState('failed');
    }
  }

  return <div className="chat-actions">
    <div className="row">
      {omLink
        ? <a className="btn primary small" href={omLink}>{L.openOm}</a>
        : <button type="button" className="btn primary small" onClick={() => copy(link, 'link')}>{state === 'link' ? `✓ ${L.copied}` : L.copyLink}</button>}
      <a className="link-btn small" href={link} target="_blank" rel="noopener noreferrer" title={L.openBrowser} aria-label={L.openBrowser}>↗</a>
    </div>
    {omLink && <button type="button" className="link-btn small" onClick={() => copy(link, 'link')}>{state === 'link' ? `✓ ${L.copied}` : L.copyLink}</button>}
    {username && <button type="button" className="link-btn small" onClick={() => copy(`@${username}`, 'user')}>{state === 'user' ? `✓ ${L.copied}` : L.copyUser}</button>}
    {state === 'link' && <span className="muted small" role="status">{L.copyHint}</span>}
    {state === 'failed' && <span className="small err-text" role="status">{L.copyFailed} <code>{link}</code></span>}
  </div>;
}
