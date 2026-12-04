import { AppShell, requireMemberOrRedirect } from '@/components/app-shell';
import { getT } from '@/lib/i18n-server';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [member, t] = await Promise.all([requireMemberOrRedirect(), getT()]);
  return <AppShell who={member.name || member.email} t={t} pages={member.pages} isAdmin={member.role === 'admin'}>{children}</AppShell>;
}
