'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Dict } from '@/lib/i18n';

export function SideNav({ t, trackerUrl }: { t: Dict['nav']; trackerUrl: string }) {
  const path = usePathname();
  const item = (href: string, label: string) =>
    <Link href={href} className="side-link" aria-current={(href === '/' ? path === '/' : path.startsWith(href)) ? 'page' : undefined}>{label}</Link>;
  return <>
    <Link href="/" className="brand"><span className="brand-mark">S</span><span><strong>SAFARI</strong><small>BACKEND</small></span></Link>
    <nav aria-label={t.main}>
      <p className="side-section">{t.backend}</p>
      {item('/', t.overview)}
      {item('/subs', t.subs)}
      {item('/welcome', t.welcome)}
      {item('/chatter', t.chatter)}
      <p className="side-section">{t.traffic}</p>
      {item('/traffic', t.social)}
      <a href={trackerUrl} className="side-link" target="_blank" rel="noopener noreferrer">{t.tracker}</a>
      <span className="side-link disabled" title={t.phoneFarmHint}>{t.phoneFarm} <em>{t.soon}</em></span>
    </nav>
  </>;
}
