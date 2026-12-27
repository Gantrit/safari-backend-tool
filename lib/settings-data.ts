import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { mergeTargets, parseNotesTemplate, DEFAULT_NOTES_TEMPLATE } from '@/lib/targets';

// Zielwerte und Notiz-Vorlage (bt_settings). Fehlt die Tabelle oder ein Eintrag, gelten die Standardwerte.
export async function loadTargets(db: SupabaseClient) {
  const { data } = await db.from('bt_settings').select('value').eq('key', 'targets').maybeSingle();
  return mergeTargets(data?.value ?? null);
}

export async function loadNotesTemplateLines(db: SupabaseClient): Promise<string[]> {
  const { data } = await db.from('bt_settings').select('value').eq('key', 'notes_template').maybeSingle();
  return Array.isArray(data?.value) ? (data!.value as unknown[]).map(String) : DEFAULT_NOTES_TEMPLATE;
}

export const loadNotesFields = async (db: SupabaseClient) => parseNotesTemplate(await loadNotesTemplateLines(db));

export type FanName = { om_account_id: number; fan_id: string; username: string | null; custom_name: string | null };

/** Namen für eine Liste von Fans (in Stücken, damit die URL kurz bleibt). Schlüssel: "account:fan". */
export async function loadFanNames(db: SupabaseClient, keys: { om_account_id: number; fan_id: string }[]) {
  const out = new Map<string, FanName>();
  const byAccount = new Map<number, Set<string>>();
  for (const k of keys) (byAccount.get(k.om_account_id) ?? byAccount.set(k.om_account_id, new Set()).get(k.om_account_id)!).add(k.fan_id);
  await Promise.all([...byAccount.entries()].flatMap(([acc, set]) => {
    const ids = [...set];
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150));
    return chunks.map(async chunk => {
      const { data } = await db.from('bt_fans').select('om_account_id, fan_id, username, custom_name').eq('om_account_id', acc).in('fan_id', chunk);
      for (const f of (data ?? []) as FanName[]) out.set(`${f.om_account_id}:${f.fan_id}`, f);
    });
  }));
  return out;
}

/** Gesamtausgaben (PPV + Trinkgeld) für eine Liste von Fans, in Stücken parallel. Schlüssel: "account:fan". */
export async function loadSpent(db: SupabaseClient, keys: { om_account_id: number; fan_id: string }[]) {
  const out = new Map<string, number>();
  const byAccount = new Map<number, Set<string>>();
  for (const k of keys) (byAccount.get(k.om_account_id) ?? byAccount.set(k.om_account_id, new Set()).get(k.om_account_id)!).add(k.fan_id);
  await Promise.all([...byAccount.entries()].flatMap(([acc, set]) => {
    const ids = [...set];
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150));
    return chunks.map(async chunk => {
      const { data, error } = await db.from('bt_fan_summary').select('fan_id, spent').eq('om_account_id', acc).in('fan_id', chunk);
      if (error) throw new Error(error.message);
      for (const f of data ?? []) out.set(`${acc}:${f.fan_id}`, Number(f.spent) || 0);
    });
  }));
  return out;
}

export const fanLabel = (f: FanName | undefined, fanId: string) => f?.custom_name || (f?.username ? `@${f.username}` : `Fan ${fanId}`);

/** Frühester Tag, bis zu dem die Historie aller Creator geladen ist (null = noch nichts nachgeladen). */
export async function historyLoadedSince(db: SupabaseClient) {
  const { data } = await db.from('bt_sync_state').select('key, value').like('key', 'history:%');
  const dates = (data ?? []).map(r => (r.value as { earliest?: string }).earliest).filter((v): v is string => !!v);
  return dates.length ? dates.sort().at(-1)! : null;
}
