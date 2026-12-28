import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RosterCreator } from '@/lib/creators';

/** Roster in Anzeige-Reihenfolge. */
export async function loadRoster(db: SupabaseClient, opts: { all?: boolean } = {}) {
  let q = db.from('bt_creator_roster').select('slug, name, alias, om_account_ids, active, sort, mm_language, plan_due_dow, team, niche');
  if (!opts.all) q = q.eq('active', true);
  const { data, error } = await q.order('sort').order('name');
  // Fehler nicht als „keine Creator“ zeigen: error.tsx bietet „Try again“ an.
  if (error) throw new Error(error.message);
  return ((data ?? []) as RosterCreator[]).map(c => ({ ...c, om_account_ids: (c.om_account_ids ?? []).map(Number) }));
}

/** Alle OM-Accounts (auch inaktive), für die Zuordnung im Formular. */
export async function loadAllAccounts(db: SupabaseClient) {
  const { data, error } = await db.from('bt_creators').select('om_account_id, username, name').order('name');
  if (error) throw new Error(error.message);
  return (data ?? []) as { om_account_id: number; username: string | null; name: string | null }[];
}
