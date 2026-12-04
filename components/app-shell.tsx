import { redirect } from 'next/navigation';
import { getTeamMember } from '@/lib/auth';
import type { Dict } from '@/lib/i18n';
import { SideNav } from '@/components/side-nav';
import { PendingProvider } from '@/components/nav-pending';

export async function requireMemberOrRedirect() {
  const member = await getTeamMember();
  if ('error' in member) redirect(member.status === 401 ? '/login' : '/not-authorized');
  return member;
}

export const SOCIAL_TRACKER_URL = process.env.NEXT_PUBLIC_SOCIAL_TRACKER_URL || 'https://safari-social-tracker.vercel.app';

// Seitennavigation wie bei CreatorHero: Bereich „Backend“ (OnlyMonsters) und „Traffic“ (Social Media, später Phone Farm).
// Liegt im Layout, damit sie beim Seitenwechsel stehen bleibt und nur der Inhalt neu lädt.
export function AppShell({ who, t, children }: { who: string; t: Dict; children: React.ReactNode }) {
  return <div className="shell">
    <aside className="sidebar">
      <SideNav t={t.nav} trackerUrl={SOCIAL_TRACKER_URL} />
      <form action="/api/auth/signout" method="post" className="who">
        <span className="muted small">{who}</span>
        <button className="link-btn">{t.common.signOut}</button>
      </form>
    </aside>
    <PendingProvider>{children}</PendingProvider>
  </div>;
}
