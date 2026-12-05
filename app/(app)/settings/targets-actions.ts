'use server';

import { revalidatePath } from 'next/cache';
import { getTeamMember } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';
import { parseNotesTemplate, parseTargetForm, TARGET_DEFS, type TargetKey } from '@/lib/targets';
import { backfillHistory } from '@/lib/sync';
import { listAccounts } from '@/lib/om';

// Zielwerte, Notiz-Vorlage und Historie (Settings). Nur aktive Admins; geschrieben wird mit der Service Role.
export type TargetsResult = { ok: boolean; code: 'saved' | 'invalid' | 'forbidden' | 'failed'; invalid?: TargetKey[]; detail?: string } | null;

async function admin() {
  const me = await getTeamMember();
  return 'error' in me || me.role !== 'admin' ? null : me;
}

export async function saveTargets(_prev: TargetsResult, form: FormData): Promise<TargetsResult> {
  const me = await admin();
  if (!me) return { ok: false, code: 'forbidden' };
  if (form.get('restore_defaults') === '1') {
    const { error } = await createAdminClient().from('bt_settings').delete().eq('key', 'targets');
    if (error) return { ok: false, code: 'failed', detail: error.message };
    revalidatePath('/', 'layout');
    return { ok: true, code: 'saved' };
  }
  const parsed = parseTargetForm(Object.fromEntries(TARGET_DEFS.map(d => [d.key, form.get(d.key)])));
  if ('invalid' in parsed) return { ok: false, code: 'invalid', invalid: parsed.invalid };
  const { error } = await createAdminClient().from('bt_settings').upsert({ key: 'targets', value: parsed.targets, updated_at: new Date().toISOString(), updated_by: me.email }, { onConflict: 'key' });
  if (error) return { ok: false, code: 'failed', detail: error.message };
  revalidatePath('/', 'layout');
  return { ok: true, code: 'saved' };
}

export async function saveNotesTemplate(_prev: TargetsResult, form: FormData): Promise<TargetsResult> {
  const me = await admin();
  if (!me) return { ok: false, code: 'forbidden' };
  const fields = parseNotesTemplate(String(form.get('template') ?? ''));
  const lines = fields.map(f => f.synonyms.join(' / '));
  const { error } = await createAdminClient().from('bt_settings').upsert({ key: 'notes_template', value: lines, updated_at: new Date().toISOString(), updated_by: me.email }, { onConflict: 'key' });
  if (error) return { ok: false, code: 'failed', detail: error.message };
  // Alte Prüfergebnisse passen nicht mehr zur Vorlage: beim nächsten Abgleich neu prüfen (Zeitstempel zurücksetzen, nichts löschen).
  await createAdminClient().from('bt_fan_notes_check').update({ checked_at: '2000-01-01T00:00:00Z' }).gte('checked_at', '2000-01-02T00:00:00Z');
  revalidatePath('/', 'layout');
  return { ok: true, code: 'saved' };
}

export async function loadHistory(): Promise<{ ok: boolean; detail: string }> {
  const me = await admin();
  if (!me) return { ok: false, detail: 'forbidden' };
  try {
    const accounts = await listAccounts();
    const r = await backfillHistory(createAdminClient(), accounts, Date.now() + 200_000);
    revalidatePath('/', 'layout');
    const done = Object.entries(r.done).map(([k, v]) => `${k} → ${v}`).join(', ');
    return { ok: !r.errors.length, detail: [done || '—', ...r.errors].join(' · ') };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
}
