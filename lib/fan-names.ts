import 'server-only';
import { after } from 'next/server';
import { selectAll } from '@/lib/data';
import { fanNameQueue, nameIsStale, type FanName } from '@/lib/fan-name-queue';
import { getFan, OmError } from '@/lib/om';
import { createAdminClient } from '@/lib/supabase/server';

type Db = ReturnType<typeof createAdminClient>;
type Key = { om_account_id: number; fan_id: string };
const LOCK = 'fannames:lock';
const LAST_RUN = 'fannames:last';
const MAX_ERRORS = 5;

/** Fragt Namen der Reihe nach ab (1 Abruf pro Sekunde und Creator) und speichert sie. Liest keine Chats. */
async function fetchNames(db: Db, accountId: number, ids: string[], deadline: number) {
  let checked = 0, named = 0;
  const errors: string[] = [];
  for (const fanId of ids) {
    if (Date.now() > deadline || errors.length >= MAX_ERRORS) break;
    try {
      const fan = await getFan(accountId, fanId);
      // 404 (Konto gelöscht): nur den Abgleich vermerken, ein früher gespeicherter Name bleibt.
      const { error } = await db.from('bt_fans').upsert({
        om_account_id: accountId, fan_id: fanId, updated_at: new Date().toISOString(),
        ...(fan ? { username: fan.username ?? null, custom_name: fan.custom_name ?? null } : {}),
      }, { onConflict: 'om_account_id,fan_id' });
      if (error) throw new Error(error.message);
      checked++;
      if (fan?.custom_name) named++;
    } catch (e) {
      errors.push(`${accountId}/${fanId}: ${(e as Error).message}`);
      // Kein Zugriff auf diesen Creator: weitere Fans würden genauso scheitern.
      if (e instanceof OmError && (e.status === 401 || e.status === 403)) break;
    }
  }
  return { checked, named, open: ids.length - checked, errors };
}

const activeAccounts = async (db: Db) => {
  const { data, error } = await db.from('bt_creators').select('om_account_id').eq('active', true).eq('archived', false);
  if (error) throw new Error(error.message);
  return (data ?? []).map(r => Number(r.om_account_id));
};

/** Cron: Namen aller Käufer, aktiven Chats und Abonnenten nachladen und auffrischen. Stand in bt_sync_state (fannames:last). */
export async function syncFanNames(budgetMs: number) {
  const db = createAdminClient();
  const deadline = Date.now() + budgetMs;
  const started = Date.now();
  const nowIso = new Date(started).toISOString();
  const accounts: Record<string, Awaited<ReturnType<typeof fetchNames>>> = {};
  await Promise.all((await activeAccounts(db)).map(async acc => {
    try {
      const [buyers, subscribers, known, state] = await Promise.all([
        selectAll<{ fan_id: string }>((a, b) => db.from('bt_fan_summary').select('fan_id').eq('om_account_id', acc).gt('spent', 0)
          .order('spent', { ascending: false }).order('fan_id').range(a, b)),
        selectAll<{ fan_id: string }>((a, b) => db.from('bt_fan_summary').select('fan_id').eq('om_account_id', acc).gt('expires_at', nowIso)
          .order('last_join_at', { ascending: false, nullsFirst: false }).order('fan_id').range(a, b)),
        selectAll<{ fan_id: string; updated_at: string | null }>((a, b) => db.from('bt_fans').select('fan_id, updated_at').eq('om_account_id', acc)
          .order('fan_id').range(a, b)),
        db.from('bt_sync_state').select('value').eq('key', `active_fans:${acc}`).maybeSingle(),
      ]);
      const queue = fanNameQueue({
        buyers: buyers.map(r => String(r.fan_id)),
        subscribers: subscribers.map(r => String(r.fan_id)),
        active: ((state.data?.value as { fan_ids?: (string | number)[] } | null)?.fan_ids ?? []).map(String),
        known: new Map(known.map(r => [String(r.fan_id), r.updated_at])),
      }, started);
      accounts[acc] = await fetchNames(db, acc, queue, deadline);
    } catch (e) {
      accounts[acc] = { checked: 0, named: 0, open: 0, errors: [(e as Error).message] };
    }
  }));
  const value = { at: nowIso, accounts };
  await db.from('bt_sync_state').upsert({ key: LAST_RUN, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  return value;
}

/** Namen der gezeigten Fans laden, höchstens 40 s und nur ein Lauf gleichzeitig. */
async function refreshShown(keys: Key[], budgetMs = 40_000) {
  const db = createAdminClient();
  const { data: lock } = await db.from('bt_sync_state').select('value').eq('key', LOCK).maybeSingle();
  const until = Date.parse((lock?.value as { until?: string } | null)?.until ?? '');
  if (Number.isFinite(until) && until > Date.now()) return;
  const setLock = (value: { until: string | null }) =>
    db.from('bt_sync_state').upsert({ key: LOCK, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  await setLock({ until: new Date(Date.now() + budgetMs + 15_000).toISOString() });
  try {
    const deadline = Date.now() + budgetMs;
    const active = new Set(await activeAccounts(db));
    const errors = (await Promise.all([...new Set(keys.map(k => k.om_account_id))].filter(a => active.has(a)).map(acc =>
      fetchNames(db, acc, keys.filter(k => k.om_account_id === acc).map(k => k.fan_id), deadline)))).flatMap(r => r.errors);
    if (errors.length) console.error('Fan-Namen:', errors.slice(0, 5).join(' | '));
  } finally {
    await setLock({ until: null });
  }
}

/**
 * Für Seiten mit Fan-Listen: fehlende oder über 24 Std. alte Namen der gezeigten Fans nach der Antwort im Hintergrund holen
 * (fehlende zuerst). Der nächste Aufruf zeigt sie.
 */
export function refreshShownNames(shown: Key[], names: Map<string, FanName>) {
  if (!process.env.ONLYMONSTER_API_KEY) return;
  const now = Date.now();
  const keys = [...new Map(shown.map(k => [`${k.om_account_id}:${k.fan_id}`, { om_account_id: k.om_account_id, fan_id: k.fan_id }])).entries()];
  const missing = keys.filter(([k]) => !names.has(k));
  const stale = keys.filter(([k]) => names.has(k) && nameIsStale(names.get(k)!.updated_at, now, 24));
  const todo = [...missing, ...stale].map(([, v]) => v);
  if (todo.length) after(() => refreshShown(todo).catch(e => console.error('Fan-Namen:', (e as Error).message)));
}
