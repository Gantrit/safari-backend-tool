import 'server-only';
import { headers } from 'next/headers';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/server';
import { parseIdentifier } from '@/lib/access';

// Serverseitige Login-Helfer. Benutzernamen stehen in bt_team_members (nur Service Role liest sie ohne Login),
// darum löst der Server sie auf; die E-Mail zu einem Benutzernamen verlässt den Server nie.

export type TeamLogin = { email: string; active: boolean; username: string | null };

/** E-Mail zum Login-Feld (E-Mail oder Benutzername). Benutzername ohne Team-Eintrag → null. */
export async function resolveLogin(identifier: unknown): Promise<{ email: string; member: TeamLogin | null } | null> {
  const id = parseIdentifier(identifier);
  if (!id) return null;
  const db = createAdminClient();
  const query = db.from('bt_team_members').select('email, active, username');
  const { data, error } = 'email' in id ? await query.eq('email', id.email).maybeSingle() : await query.eq('username', id.username).maybeSingle();
  if (error && !('email' in id)) throw new Error(error.message);
  const member = (data as TeamLogin | null) ?? null;
  if ('email' in id) return { email: id.email, member };
  return member ? { email: member.email, member } : null;
}

export async function siteOrigin() {
  const h = await headers();
  const host = h.get('x-forwarded-host') || h.get('host');
  const proto = h.get('x-forwarded-proto') || (host?.startsWith('127.0.0.1') || host?.startsWith('localhost') ? 'http' : 'https');
  return process.env.NEXT_PUBLIC_SITE_URL || (host ? `${proto}://${host}` : '');
}

/**
 * Supabase-Client ohne Cookies im Implicit Flow: Links aus E-Mails (Login, Passwort-Reset) werden oft auf einem
 * anderen Gerät geöffnet (Handy). PKCE bräuchte dort den Code-Verifier; im Implicit Flow kommen die Tokens im
 * #Fragment an und /auth/session setzt die Sitzung.
 */
export function implicitClient() {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Auth-Konto zu einer E-Mail (Auth wird mit dem Social Tracker geteilt; wenige Konten, daher seitenweise suchen). */
export async function findAuthUserId(email: string): Promise<string | null> {
  const admin = createAdminClient().auth.admin;
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(error.message);
    const hit = data.users.find(u => u.email?.toLowerCase() === email);
    if (hit) return hit.id;
    if (data.users.length < 200) return null;
  }
  return null;
}
