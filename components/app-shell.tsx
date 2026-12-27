import { redirect } from 'next/navigation';
import { getTeamMember } from '@/lib/auth';
import { PAGE_PATH, type PageKey } from '@/lib/access';
import type { Dict } from '@/lib/i18n';
import { Sidebar } from '@/components/sidebar';
import { SideNav } from '@/components/side-nav';
import { PendingProvider } from '@/components/nav-pending';
import { DeniedNotice } from '@/components/denied-notice';
import { Suspense } from 'react';
import Link from 'next/link';

export async function requireMemberOrRedirect() {
  const member = await getTeamMember();
  if ('error' in member) redirect(member.status === 401 ? '/login' : '/not-authorized');
  return member;
}

/** Wie requireMemberOrRedirect, prüft zusätzlich das Seitenrecht. Gesperrt → erste erlaubte Seite. */
export async function requirePage(page: PageKey) {
  const member = await requireMemberOrRedirect();
  if (!member.pages.includes(page)) redirect(member.pages[0] ? `${PAGE_PATH[member.pages[0]]}?denied=${page}` : '/not-authorized');
  return member;
}

export async function requireAdmin() {
  const member = await requireMemberOrRedirect();
  if (member.role !== 'admin') redirect(member.pages[0] ? `${PAGE_PATH[member.pages[0]]}?denied=settings` : '/not-authorized');
  return member;
}

export const SOCIAL_TRACKER_URL = process.env.NEXT_PUBLIC_SOCIAL_TRACKER_URL || 'https://safari-social-tracker.vercel.app';

// Seitennavigation wie bei CreatorHero: Bereich „Backend“ (OnlyMonsters) und „Traffic“ (Social Media, später Phone Farm).
// Liegt im Layout, damit sie beim Seitenwechsel stehen bleibt und nur der Inhalt neu lädt.
export function AppShell({ who, t, pages, isAdmin, children }: { who: string; t: Dict; pages: PageKey[]; isAdmin: boolean; children: React.ReactNode }) {
  return <div className="shell">
    <Sidebar labels={{ menu: t.common.menu, close: t.common.close }}>
      <SideNav t={t.nav} trackerUrl={SOCIAL_TRACKER_URL} pages={pages} isAdmin={isAdmin} />
      <form action="/api/auth/signout" method="post" className="who">
        <Link href="/account" className="small who-link" title={t.account.title}>{who} · {t.account.title}</Link>
        <button className="link-btn">{t.common.signOut}</button>
      </form>
    </Sidebar>
    <PendingProvider><Suspense fallback={null}><DeniedNotice text={t.denied.page} /></Suspense>{children}</PendingProvider>
  </div>;
}
