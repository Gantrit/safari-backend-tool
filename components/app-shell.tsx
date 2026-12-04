import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTeamMember } from '@/lib/auth';

export async function requireMemberOrRedirect() {
  const member = await getTeamMember();
  if ('error' in member) redirect(member.status === 401 ? '/login' : '/not-authorized');
  return member;
}

type Active = 'dashboard' | 'subs' | 'welcome' | 'chatter' | 'traffic';

export const SOCIAL_TRACKER_URL = process.env.NEXT_PUBLIC_SOCIAL_TRACKER_URL || 'https://safari-social-tracker.vercel.app';

// Seitennavigation wie bei CreatorHero: Bereich „Backend“ (OnlyMonsters) und „Traffic“ (Social Media, später Phone Farm).
export function AppShell({ active, who, children }: { active: Active; who: string; children: React.ReactNode }) {
  const item = (key: Active, href: string, label: string) =>
    <Link href={href} className="side-link" aria-current={active === key ? 'page' : undefined}>{label}</Link>;
  return <div className="shell">
    <aside className="sidebar">
      <Link href="/" className="brand"><span className="brand-mark">S</span><span><strong>SAFARI</strong><small>BACKEND</small></span></Link>
      <nav aria-label="Hauptnavigation">
        <p className="side-section">Backend</p>
        {item('dashboard', '/', 'Overview')}
        {item('subs', '/subs', 'Neue Subs')}
        {item('welcome', '/welcome', 'Welcome-Message-Tracking')}
        {item('chatter', '/chatter', 'Chatter')}
        <p className="side-section">Traffic</p>
        {item('traffic', '/traffic', 'Social Media')}
        <a href={SOCIAL_TRACKER_URL} className="side-link" target="_blank" rel="noopener noreferrer">Social Tracker ↗</a>
        <span className="side-link disabled" title="Kopplung mit der Phone Farm folgt">Phone Farm <em>bald</em></span>
      </nav>
      <form action="/api/auth/signout" method="post" className="who">
        <span className="muted small">{who}</span>
        <button className="link-btn">Abmelden</button>
      </form>
    </aside>
    <main className="content">{children}</main>
  </div>;
}
