'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getTeamMember } from '@/lib/auth';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/server';
import { checkChange, checkPassword, isPage, isRole, normalizeEmail, normalizePages, normalizeUsername, type Member, type TeamRole } from '@/lib/access';
import { findAuthUserId } from '@/lib/login';

// Team-Verwaltung (Settings). Jede Aktion prüft zuerst, ob der Aufrufer aktiver Admin ist,
// und schreibt dann mit der Service Role (wie alle Daten im Tool). Auth-Konten werden nie gelöscht:
// sie werden mit dem Social Tracker geteilt.

export type ResultCode = 'invited' | 'existing' | 'added' | 'reactivated' | 'saved' | 'already' | 'badEmail' | 'badRole'
  | 'linkSent' | 'self' | 'last_admin' | 'not_found' | 'forbidden' | 'failed' | 'noPages'
  | 'created' | 'existingKept' | 'badUsername' | 'usernameTaken' | 'pwSet' | 'pwCreated' | 'short' | 'long'
  | 'archived' | 'unarchived';
export type ActionResult = { ok: boolean; code: ResultCode; email?: string; detail?: string } | null;

async function requireAdminAction() {
  const me = await getTeamMember();
  if ('error' in me || me.role !== 'admin') return null;
  return me;
}

async function loadTeam(): Promise<(Member & { username: string | null })[]> {
  const { data, error } = await createAdminClient().from('bt_team_members').select('*');
  if (error) throw new Error(error.message);
  return (data ?? []).map(r => ({ email: r.email, name: r.name, role: r.role, active: r.active, pages: Array.isArray(r.pages) ? r.pages : null, username: r.username ?? null }));
}

const isUniqueViolation = (e: { code?: string; message?: string }) => e.code === '23505' || /duplicate key|unique/i.test(e.message ?? '');
const isExistsError = (e: { code?: string; message?: string }) => /already been registered|already registered|already exists|email_exists/i.test(`${e.message ?? ''} ${e.code ?? ''}`);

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
  if (isExistsError(error)) {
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
  const usernameRaw = String(form.get('username') ?? '').trim();
  const username = usernameRaw ? normalizeUsername(usernameRaw) : null;
  if (usernameRaw && !username) return { ok: false, code: 'badUsername', email };
  const password = String(form.get('password') ?? '');
  if (password) { const p = checkPassword(password); if (p) return { ok: false, code: p, email }; }

  try {
    const db = createAdminClient();
    const team = await loadTeam();
    const existing = team.find(m => m.email === email);
    if (existing?.active) return { ok: false, code: 'already', email };
    if (username && team.some(m => m.username === username && m.email !== email)) return { ok: false, code: 'usernameTaken', email };
    const row = {
      email, name: name ?? existing?.name ?? null, role, active: true, pages: normalizePages(role as TeamRole, pages),
      ...(username ? { username } : {}), invited_by: me.email, invited_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    const { error } = await db.from('bt_team_members').upsert(row, { onConflict: 'email' });
    if (error) return { ok: false, code: isUniqueViolation(error) ? 'usernameTaken' : 'failed', email, detail: error.message };
    revalidatePath('/settings');
    if (existing) return { ok: true, code: 'reactivated', email };
    if (password) {
      // Konto direkt mit Passwort anlegen (keine E-Mail nötig). Gibt es das Konto schon (Social Tracker), bleibt sein Passwort unangetastet.
      const { error: createError } = await db.auth.admin.createUser({ email, password, email_confirm: true });
      if (!createError) return { ok: true, code: 'created', email };
      if (isExistsError(createError)) return { ok: true, code: 'existingKept', email };
      return { ok: true, code: 'added', email, detail: createError.message };
    }
    const sent = await sendInvite(email);
    if (typeof sent === 'object') return { ok: true, code: 'added', email, detail: sent.failed };
    return { ok: true, code: sent, email };
  } catch (e) {
    return { ok: false, code: 'failed', email, detail: e instanceof Error ? e.message : String(e) };
  }
}

async function change(emailRaw: string, patch: { role?: TeamRole; active?: boolean; pages?: string[] | null; name?: string | null; username?: string | null; remove?: boolean }): Promise<ActionResult> {
  const me = await requireAdminAction();
  if (!me) return { ok: false, code: 'forbidden' };
  const email = normalizeEmail(emailRaw);
  if (!email) return { ok: false, code: 'badEmail' };
  try {
    const team = await loadTeam();
    const problem = checkChange(me.email, team, email, patch);
    if (problem) return { ok: false, code: problem as ResultCode, email };
    if (patch.username && team.some(m => m.username === patch.username && m.email !== email)) return { ok: false, code: 'usernameTaken', email };
    const db = createAdminClient();
    const { error } = patch.remove
      ? await db.from('bt_team_members').delete().eq('email', email)
      : await db.from('bt_team_members').update({
        ...(patch.role ? { role: patch.role } : {}),
        ...(patch.active !== undefined ? { active: patch.active } : {}),
        ...(patch.pages !== undefined ? { pages: patch.pages } : {}),
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.username !== undefined ? { username: patch.username } : {}),
        updated_at: new Date().toISOString(),
      }).eq('email', email);
    if (error) return { ok: false, code: isUniqueViolation(error) ? 'usernameTaken' : 'failed', email, detail: error.message };
    revalidatePath('/', 'layout');
    return { ok: true, code: 'saved', email };
  } catch (e) {
    return { ok: false, code: 'failed', email, detail: e instanceof Error ? e.message : String(e) };
  }
}

export async function updateMember(email: string, role: string, pages: string[], name: string, username = ''): Promise<ActionResult> {
  if (!isRole(role)) return { ok: false, code: 'badRole', email };
  const clean = pages.filter(isPage);
  if (role === 'chatter' && clean.length === 0) return { ok: false, code: 'noPages', email };
  const u = username.trim() ? normalizeUsername(username) : null;
  if (username.trim() && !u) return { ok: false, code: 'badUsername', email };
  return change(email, { role, pages: normalizePages(role, clean), name: name.trim().slice(0, 80) || null, username: u });
}

/**
 * Passwort für ein Team-Mitglied setzen (z. B. erstes Login der Chatter, vergessenes Passwort ohne E-Mail).
 * Ohne Konto wird es angelegt (bestätigt, keine E-Mail). Das Konto wird mit dem Social Tracker geteilt: das Passwort gilt dort auch.
 */
export async function setMemberPassword(emailRaw: string, password: string): Promise<ActionResult> {
  const me = await requireAdminAction();
  if (!me) return { ok: false, code: 'forbidden' };
  const email = normalizeEmail(emailRaw);
  if (!email) return { ok: false, code: 'badEmail' };
  const problem = checkPassword(password);
  if (problem) return { ok: false, code: problem, email };
  try {
    const team = await loadTeam();
    if (!team.some(m => m.email === email)) return { ok: false, code: 'not_found', email };
    const admin = createAdminClient().auth.admin;
    const id = await findAuthUserId(email);
    if (id) {
      const { error } = await admin.updateUserById(id, { password, email_confirm: true });
      return error ? { ok: false, code: 'failed', email, detail: error.message } : { ok: true, code: 'pwSet', email };
    }
    const { error } = await admin.createUser({ email, password, email_confirm: true });
    return error ? { ok: false, code: 'failed', email, detail: error.message } : { ok: true, code: 'pwCreated', email };
  } catch (e) {
    return { ok: false, code: 'failed', email, detail: e instanceof Error ? e.message : String(e) };
  }
}

/** Creator in allen Filtern aus- oder wieder einblenden. Daten bleiben erhalten. */
export async function setCreatorArchived(omAccountId: number, archived: boolean): Promise<ActionResult> {
  const me = await requireAdminAction();
  if (!me) return { ok: false, code: 'forbidden' };
  if (!Number.isInteger(omAccountId)) return { ok: false, code: 'not_found' };
  const { error } = await createAdminClient().from('bt_creators').update({ archived }).eq('om_account_id', omAccountId);
  if (error) return { ok: false, code: 'failed', detail: error.message };
  revalidatePath('/', 'layout');
  return { ok: true, code: archived ? 'archived' : 'unarchived' };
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
