'use server';

import { getTeamMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { checkPassword } from '@/lib/access';

export type PwResult = { ok: boolean; code: 'saved' | 'short' | 'long' | 'mismatch' | 'same' | 'weak' | 'reauth' | 'forbidden' | 'failed'; detail?: string } | null;

/** Eigenes Passwort setzen oder ändern (auch nach Reset-Link oder Einladung). Gilt für das geteilte Supabase-Konto. */
export async function changePassword(_prev: PwResult, form: FormData): Promise<PwResult> {
  const me = await getTeamMember();
  if ('error' in me) return { ok: false, code: 'forbidden' };
  const password = form.get('password');
  const problem = checkPassword(password);
  if (problem) return { ok: false, code: problem };
  if (password !== form.get('confirm')) return { ok: false, code: 'mismatch' };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: password as string });
  if (!error) return { ok: true, code: 'saved' };
  if (error.code === 'same_password') return { ok: false, code: 'same' };
  if (error.code === 'weak_password') return { ok: false, code: 'weak', detail: error.message };
  if (error.code === 'reauthentication_needed') return { ok: false, code: 'reauth' };
  return { ok: false, code: 'failed', detail: error.message };
}
