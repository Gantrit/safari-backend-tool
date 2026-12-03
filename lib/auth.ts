import 'server-only';
import { createClient } from '@/lib/supabase/server';

export type TeamRole = 'admin' | 'chatter';

export async function getTeamMember() {
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user?.email) return { error: 'Nicht angemeldet', status: 401 as const };
  const { data, error } = await client
    .from('bt_team_members')
    .select('email, name, role, active')
    .eq('email', user.email.toLowerCase())
    .maybeSingle();
  if (error) return { error: 'Team-Zugang konnte nicht geprüft werden', status: 500 as const };
  if (!data || !data.active) return { error: 'Kein Zugang', status: 403 as const };
  return { user, name: data.name as string | null, role: data.role as TeamRole, status: 200 as const };
}
