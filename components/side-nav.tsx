'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Dict } from '@/lib/i18n';
import type { PageKey } from '@/lib/access';

// Zeigt nur Seiten, die die Person sehen darf (Rechte unter Settings).
export function SideNav({ t, trackerUrl, pages, isAdmin }: { t: Dict['nav']; trackerUrl: string; pages: PageKey[]; isAdmin: boolean }) {
  const path = usePathname();
  const item = (page: PageKey | 'settings', href: string, label: string) =>
    (page === 'settings' ? isAdmin : pages.includes(page)) &&
    <Link href={href} className="side-link" aria-current={(href === '/' ? path === '/' : path.startsWith(href)) ? 'page' : undefined}>{label}</Link>;
  const work = (['alerts', 'checklists', 'shiftreports', 'scripts', 'spenders', 'fans', 'notes', 'creators', 'massplan'] as PageKey[]).some(p => pages.includes(p));
  const backend = (['insights', 'overview', 'subs', 'welcome', 'messages', 'revenue', 'chatter'] as PageKey[]).some(p => pages.includes(p));
  const traffic = pages.includes('traffic');
  return <>
    <Link href="/" className="brand"><span className="brand-mark">S</span><span><strong>SAFARI</strong><small>BACKEND</small></span></Link>
    <nav aria-label={t.main}>
      {work && <p className="side-section">{t.work}</p>}
      {item('alerts', '/alerts', t.alerts)}
      {item('checklists', '/checklists', t.checklists)}
      {item('shiftreports', '/shift-reports', t.shiftreports)}
      {item('scripts', '/scripts', t.scripts)}
      {item('spenders', '/spenders', t.spenders)}
      {item('fans', '/fans', t.fans)}
      {item('notes', '/notes', t.notes)}
      {item('creators', '/creators', t.creators)}
      {item('massplan', '/mass-plan', t.massplan)}
      {backend && <p className="side-section">{t.backend}</p>}
      {item('insights', '/insights', t.insights)}
      {item('overview', '/', t.overview)}
      {item('subs', '/subs', t.subs)}
      {item('welcome', '/welcome', t.welcome)}
      {item('messages', '/messages', t.messages)}
      {item('revenue', '/revenue', t.revenue)}
      {item('chatter', '/chatter', t.chatter)}
      {traffic && <>
        <p className="side-section">{t.traffic}</p>
        {item('traffic', '/traffic', t.social)}
        <a href={trackerUrl} className="side-link" target="_blank" rel="noopener noreferrer">{t.tracker}</a>
        <span className="side-link disabled" title={t.phoneFarmHint}>{t.phoneFarm} <em>{t.soon}</em></span>
      </>}
      {isAdmin && <>
        <p className="side-section">{t.admin}</p>
        {item('settings', '/settings', t.settings)}
      </>}
    </nav>
  </>;
}
