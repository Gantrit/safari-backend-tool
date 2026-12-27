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
// So viele Fehler nacheinander beenden einen Lauf; einzelne Ablehnungen (429) bremsen ihn nur.
const MAX_ERRORS = 5;
const NEW_SUB_HOURS = 72;
const keyOf = (k: Key) => `${k.om_account_id}:${k.fan_id}`;

// Eine Antwort dauert rund 2 s: mehrere Abrufe überlappen sich, damit wirklich einer pro Sekunde startet (Abstand hält getFan ein).
const WORKERS = 3;

/** Fragt Namen der Reihe nach ab (OnlyMonsters: 1 Abruf pro Sekunde für alle Creator zusammen) und speichert sie. Liest keine Chats. */
async function fetchNames(db: Db, keys: Key[], deadline: number) {
  let checked = 0, named = 0, failedInRow = 0;
  const errors: string[] = [];
  const denied = new Set<number>();
  let next = 0;
  const worker = async () => {
    for (let k = next++; k < keys.length; k = next++) {
      const { om_account_id, fan_id } = keys[k];
      if (Date.now() > deadline || failedInRow >= MAX_ERRORS) break;
      if (denied.has(om_account_id)) continue;
      try {
        const fan = await getFan(om_account_id, fan_id);
        // 404 (Konto gelöscht): nur den Abgleich vermerken, ein früher gespeicherter Name bleibt.
        const { error } = await db.from('bt_fans').upsert({
          om_account_id, fan_id, updated_at: new Date().toISOString(),
          ...(fan ? { username: fan.username ?? null, custom_name: fan.custom_name ?? null } : {}),
        }, { onConflict: 'om_account_id,fan_id' });
        if (error) throw new Error(error.message);
        checked++;
        failedInRow = 0;
        if (fan?.custom_name) named++;
      } catch (e) {
        errors.push(`${om_account_id}/${fan_id}: ${(e as Error).message}`);
        // Kein Zugriff auf diesen Creator: weitere Fans würden genauso scheitern, die anderen Creator nicht.
        if (e instanceof OmError && (e.status === 401 || e.status === 403)) denied.add(om_account_id);
        else failedInRow++;
      }
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  return { checked, named, open: keys.length - checked, errors };
}

// Nur OnlyFans: Fansly erlaubt nur 6 Abrufe pro Minute und würde die gemeinsame Warteschlange aufhalten.
const activeAccounts = async (db: Db) => {
  const { data, error } = await db.from('bt_creators').select('om_account_id').eq('active', true).eq('archived', false).eq('platform', 'onlyfans');
  if (error) throw new Error(error.message);
  return (data ?? []).map(r => Number(r.om_account_id));
};

/** Cron: Namen neuer Subs, aller Käufer, aktiven Chats und Abonnenten nachladen und auffrischen. Stand in bt_sync_state (fannames:last). */
export async function syncFanNames(budgetMs: number) {
  const db = createAdminClient();
  const started = Date.now();
  const deadline = started + budgetMs;
  const nowIso = new Date(started).toISOString();
  const freshFrom = started - NEW_SUB_HOURS * 3600_000;
  const lists = await Promise.all((await activeAccounts(db)).map(async acc => {
    const key = (fanId: string | number) => `${acc}:${fanId}`;
    const [buyers, subscribers, known, state] = await Promise.all([
      selectAll<{ fan_id: string; spent: number }>((a, b) => db.from('bt_fan_summary').select('fan_id, spent').eq('om_account_id', acc).gt('spent', 0)
        .order('spent', { ascending: false }).order('fan_id').range(a, b)),
      selectAll<{ fan_id: string; last_join_at: string | null }>((a, b) => db.from('bt_fan_summary').select('fan_id, last_join_at').eq('om_account_id', acc).gt('expires_at', nowIso)
        .order('last_join_at', { ascending: false, nullsFirst: false }).order('fan_id').range(a, b)),
      selectAll<{ fan_id: string; updated_at: string | null }>((a, b) => db.from('bt_fans').select('fan_id, updated_at').eq('om_account_id', acc)
        .order('fan_id').range(a, b)),
      db.from('bt_sync_state').select('value').eq('key', `active_fans:${acc}`).maybeSingle(),
    ]);
    return {
      buyers: buyers.map(r => ({ key: key(r.fan_id), spent: Number(r.spent) || 0 })),
      fresh: subscribers.filter(r => Date.parse(r.last_join_at ?? '') > freshFrom).map(r => key(r.fan_id)),
      subscribers: subscribers.map(r => key(r.fan_id)),
      active: ((state.data?.value as { fan_ids?: (string | number)[] } | null)?.fan_ids ?? []).map(key),
      known: known.map(r => [key(r.fan_id), r.updated_at] as const),
    };
  }));
  const queue = fanNameQueue({
    fresh: lists.flatMap(l => l.fresh), buyers: lists.flatMap(l => l.buyers), active: lists.flatMap(l => l.active),
    subscribers: lists.flatMap(l => l.subscribers), known: new Map(lists.flatMap(l => l.known)),
  }, started);
  const result = await fetchNames(db, queue.map(k => {
    const [acc, fanId] = k.split(':');
    return { om_account_id: Number(acc), fan_id: fanId };
  }), deadline);
  const value = { at: nowIso, ...result, errors: result.errors.slice(0, 20), errorCount: result.errors.length };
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
    const { errors } = await fetchNames(db, keys.filter(k => active.has(k.om_account_id)), deadline);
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
  const keys = [...new Map(shown.map(k => [keyOf(k), { om_account_id: k.om_account_id, fan_id: k.fan_id }])).entries()];
  const missing = keys.filter(([k]) => !names.has(k));
  const stale = keys.filter(([k]) => names.has(k) && nameIsStale(names.get(k)!.updated_at, now, 24));
  const todo = [...missing, ...stale].map(([, v]) => v);
  if (todo.length) after(() => refreshShown(todo).catch(e => console.error('Fan-Namen:', (e as Error).message)));
}
