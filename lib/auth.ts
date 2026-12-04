import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { allowedPages, type PageKey, type TeamRole } from '@/lib/access';

export type { TeamRole };

// Einmal pro Anfrage: Layout und Seite teilen sich das Ergebnis.
// getClaims prüft das JWT lokal (ohne Rundreise zum Auth-Server, wenn das Projekt asymmetrische Keys nutzt).
// select('*'), damit die Prüfung auch vor Migration 004 (Spalte pages) funktioniert.
export const getTeamMember = cache(async () => {
  const client = await createClient();
  const { data: claimsData } = await client.auth.getClaims();
  const email = typeof claimsData?.claims?.email === 'string' ? claimsData.claims.email : null;
  if (!email) return { error: 'Not signed in', status: 401 as const };
  const { data, error } = await client
    .from('bt_team_members')
    .select('*')
    .eq('email', email.toLowerCase())
    .maybeSingle();
  if (error) return { error: 'Team access could not be checked', status: 500 as const };
  if (!data || !data.active) return { error: 'No access', status: 403 as const };
  const role = data.role as TeamRole;
  const pages: PageKey[] = allowedPages({ role, pages: Array.isArray(data.pages) ? data.pages as string[] : null });
  return { email: email.toLowerCase(), name: data.name as string | null, role, pages, status: 200 as const };
});
