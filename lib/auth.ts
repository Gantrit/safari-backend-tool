import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

export type TeamRole = 'admin' | 'chatter';

// Einmal pro Anfrage: Layout und Seite teilen sich das Ergebnis.
// getClaims prüft das JWT lokal (ohne Rundreise zum Auth-Server, wenn das Projekt asymmetrische Keys nutzt).
export const getTeamMember = cache(async () => {
  const client = await createClient();
  const { data: claimsData } = await client.auth.getClaims();
  const email = typeof claimsData?.claims?.email === 'string' ? claimsData.claims.email : null;
  if (!email) return { error: 'Not signed in', status: 401 as const };
  const { data, error } = await client
    .from('bt_team_members')
    .select('email, name, role, active')
    .eq('email', email.toLowerCase())
    .maybeSingle();
  if (error) return { error: 'Team access could not be checked', status: 500 as const };
  if (!data || !data.active) return { error: 'No access', status: 403 as const };
  return { email, name: data.name as string | null, role: data.role as TeamRole, status: 200 as const };
});
