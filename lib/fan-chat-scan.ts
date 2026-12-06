import 'server-only';
import type { createAdminClient } from '@/lib/supabase/server';
import { backfillFanChats } from '@/lib/sync';

type Db = ReturnType<typeof createAdminClient>;
const LOCK = 'chatscan:lock';

/**
 * Liest im Hintergrund die Chats der Fans, die eine Seite gerade zeigt und deren „Last chat“ noch fehlt
 * (höchstens 45 s, nur ein Lauf gleichzeitig). Jeder Chat wird danach bei Bedarf wieder auf ungelesen gesetzt.
 */
export async function scanPendingChats(db: Db, fans: { om_account_id: number; fan_id: string }[], budgetMs = 45_000) {
  if (!fans.length) return;
  const { data: lock } = await db.from('bt_sync_state').select('value').eq('key', LOCK).maybeSingle();
  const until = Date.parse((lock?.value as { until?: string } | null)?.until ?? '');
  if (Number.isFinite(until) && until > Date.now()) return;
  await db.from('bt_sync_state').upsert({ key: LOCK, value: { until: new Date(Date.now() + budgetMs + 15_000).toISOString() }, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  try {
    const accounts = [...new Set(fans.map(f => f.om_account_id))].map(id => ({ id, platform: 'onlyfans', platform_account_id: '' }));
    await backfillFanChats(db, accounts, Date.now() + budgetMs, fans.slice(0, 150));
  } finally {
    await db.from('bt_sync_state').upsert({ key: LOCK, value: { until: null }, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  }
}
