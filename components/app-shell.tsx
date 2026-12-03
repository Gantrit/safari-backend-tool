import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTeamMember } from '@/lib/auth';

export async function requireMemberOrRedirect() {
  const member = await getTeamMember();
  if ('error' in member) redirect(member.status === 401 ? '/login' : '/not-authorized');
  return member;
}

export function AppShell({ active, who, children }: { active: 'dashboard' | 'subs'; who: string; children: React.ReactNode }) {
  return <div className="shell">
    <header className="topbar">
      <Link href="/" className="brand"><span className="brand-mark">S</span><span><strong>SAFARI</strong><small>BACKEND</small></span></Link>
      <nav>
        <Link href="/" aria-current={active === 'dashboard' ? 'page' : undefined}>Dashboard</Link>
        <Link href="/subs" aria-current={active === 'subs' ? 'page' : undefined}>Neue Subs</Link>
      </nav>
      <form action="/api/auth/signout" method="post" className="who">
        <span className="muted small">{who}</span>
        <button className="link-btn">Abmelden</button>
      </form>
    </header>
    <main className="content">{children}</main>
  </div>;
}
