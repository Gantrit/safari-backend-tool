'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getTeamMember } from '@/lib/auth';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/server';
import { checkChange, isPage, isRole, normalizeEmail, normalizePages, type Member, type TeamRole } from '@/lib/access';

// Team-Verwaltung (Settings). Jede Aktion prüft zuerst, ob der Aufrufer aktiver Admin ist,
// und schreibt dann mit der Service Role (wie alle Daten im Tool). Auth-Konten werden nie gelöscht:
// sie werden mit dem Social Tracker geteilt.

export type ResultCode = 'invited' | 'existing' | 'added' | 'reactivated' | 'saved' | 'already' | 'badEmail' | 'badRole'
  | 'linkSent' | 'self' | 'last_admin' | 'not_found' | 'forbidden' | 'failed' | 'noPages';
export type ActionResult = { ok: boolean; code: ResultCode; email?: string; detail?: string } | null;

async function requireAdminAction() {
  const me = await getTeamMember();
  if ('error' in me || me.role !== 'admin') return null;
  return me;
}

async function loadTeam(): Promise<Member[]> {
  const { data, error } = await createAdminClient().from('bt_team_members').select('*');
  if (error) throw new Error(error.message);
  return (data ?? []).map(r => ({ email: r.email, name: r.name, role: r.role, active: r.active, pages: Array.isArray(r.pages) ? r.pages : null }));
}

async function siteOrigin() {
  const h = await headers();
  const host = h.get('x-forwarded-host') || h.get('host');
  const proto = h.get('x-forwarded-proto') || 'https';
  return process.env.NEXT_PUBLIC_SITE_URL || (host ? `${proto}://${host}` : '');
}

function pagesFrom(form: FormData) {
  return form.getAll('pages').map(String).filter(isPage);
}

/**
 * Login-Link per E-Mail für ein bestehendes Konto. Implicit Flow, weil der Link in einem anderen Browser
 * geöffnet wird als dem des Admins (PKCE bräuchte dort den Code-Verifier); /login liest die Tokens aus dem Fragment.
 */
async function sendLoginLink(email: string) {
  const origin = await siteOrigin();
  const client = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: false } });
  return error ? error.message : null;
}

/** Neue Person: Supabase-Einladung. Konto existiert schon (z. B. aus dem Social Tracker): Login-Link stattdessen. */
async function sendInvite(email: string): Promise<'invited' | 'existing' | { failed: string }> {
  const origin = await siteOrigin();
  const { error } = await createAdminClient().auth.admin.inviteUserByEmail(email, { redirectTo: `${origin}/auth/callback` });
  if (!error) return 'invited';
  if (/already been registered|already registered|already exists|email_exists/i.test(`${error.message} ${error.code ?? ''}`)) {
    const failed = await sendLoginLink(email);
    return failed ? { failed } : 'existing';
  }
  return { failed: error.message };
}

export async function inviteMember(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const me = await requireAdminAction();
  if (!me) return { ok: false, code: 'forbidden' };
  const email = normalizeEmail(form.get('email'));
  if (!email) return { ok: false, code: 'badEmail' };
  const role = form.get('role');
  if (!isRole(role)) return { ok: false, code: 'badRole' };
  const pages = pagesFrom(form);
  if (role === 'chatter' && pages.length === 0) return { ok: false, code: 'noPages', email };
  const name = String(form.get('name') ?? '').trim().slice(0, 80) || null;

  try {
    const db = createAdminClient();
    const team = await loadTeam();
    const existing = team.find(m => m.email === email);
    if (existing?.active) return { ok: false, code: 'already', email };
    const row = { email, name: name ?? existing?.name ?? null, role, active: true, pages: normalizePages(role as TeamRole, pages), invited_by: me.email, invited_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    const { error } = await db.from('bt_team_members').upsert(row, { onConflict: 'email' });
    if (error) return { ok: false, code: 'failed', email, detail: error.message };
    revalidatePath('/settings');
    if (existing) return { ok: true, code: 'reactivated', email };
    const sent = await sendInvite(email);
    if (typeof sent === 'object') return { ok: true, code: 'added', email, detail: sent.failed };
    return { ok: true, code: sent, email };
  } catch (e) {
    return { ok: false, code: 'failed', email, detail: e instanceof Error ? e.message : String(e) };
  }
}

async function change(emailRaw: string, patch: { role?: TeamRole; active?: boolean; pages?: string[] | null; name?: string | null; remove?: boolean }): Promise<ActionResult> {
  const me = await requireAdminAction();
  if (!me) return { ok: false, code: 'forbidden' };
  const email = normalizeEmail(emailRaw);
  if (!email) return { ok: false, code: 'badEmail' };
  try {
    const team = await loadTeam();
    const problem = checkChange(me.email, team, email, patch);
    if (problem) return { ok: false, code: problem as ResultCode, email };
    const db = createAdminClient();
    const { error } = patch.remove
      ? await db.from('bt_team_members').delete().eq('email', email)
      : await db.from('bt_team_members').update({
        ...(patch.role ? { role: patch.role } : {}),
        ...(patch.active !== undefined ? { active: patch.active } : {}),
        ...(patch.pages !== undefined ? { pages: patch.pages } : {}),
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        updated_at: new Date().toISOString(),
      }).eq('email', email);
    if (error) return { ok: false, code: 'failed', email, detail: error.message };
    revalidatePath('/', 'layout');
    return { ok: true, code: 'saved', email };
  } catch (e) {
    return { ok: false, code: 'failed', email, detail: e instanceof Error ? e.message : String(e) };
  }
}

export async function updateMember(email: string, role: string, pages: string[], name: string): Promise<ActionResult> {
  if (!isRole(role)) return { ok: false, code: 'badRole', email };
  const clean = pages.filter(isPage);
  if (role === 'chatter' && clean.length === 0) return { ok: false, code: 'noPages', email };
  return change(email, { role, pages: normalizePages(role, clean), name: name.trim().slice(0, 80) || null });
}

export async function setMemberActive(email: string, active: boolean) {
  return change(email, { active });
}

export async function removeMember(email: string) {
  return change(email, { remove: true });
}

/** Login-Link erneut senden (Einladung, falls es noch kein Konto gibt). */
export async function resendInvite(emailRaw: string): Promise<ActionResult> {
  const me = await requireAdminAction();
  if (!me) return { ok: false, code: 'forbidden' };
  const email = normalizeEmail(emailRaw);
  if (!email) return { ok: false, code: 'badEmail' };
  const sent = await sendInvite(email);
  if (typeof sent === 'object') return { ok: false, code: 'failed', email, detail: sent.failed };
  return { ok: true, code: sent === 'existing' ? 'linkSent' : 'invited', email };
}
