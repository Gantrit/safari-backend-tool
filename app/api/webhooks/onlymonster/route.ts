import { createHmac, timingSafeEqual } from 'node:crypto';
import { after, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { CHAT_LIVE_KEY, markState, telegramFanEvent, telegramSweep } from '@/lib/telegram';

// Telegram-Meldungen laufen nach der Antwort weiter (OnlyMonsters wartet höchstens 15 s).
export const maxDuration = 60;

// OnlyMonsters-Webhooks (Einrichtung in OnlyMonsters unter API -> Webhooks).
// Signatur laut Doku: hex(HMAC-SHA256(secret, `${x-om-webhook-timestamp}.${rawBody}`)).

type Account = { account_id?: string; platform_account_id?: string | number; platform?: string };
type Event =
  | { type: 'fans.subscription.new_subscriber'; payload: { fan_id: string; fan_username: string | null; fan_custom_name: string | null; account: Account } }
  | { type: 'chat.message'; payload: { account: Account; message: { fan_id: string; fan_username: string | null; fan_custom_name: string | null; from_id: string; created_at: string } } }
  | { type: string; payload: Record<string, unknown> };

function validSignature(secret: string, timestamp: string, raw: string, signature: string) {
  const expected = createHmac('sha256', secret).update(`${timestamp}.${raw}`).digest('hex');
  const a = Buffer.from(signature, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const secret = process.env.ONLYMONSTER_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: 'Webhook nicht konfiguriert' }, { status: 503 });
  const raw = await request.text();
  const timestamp = request.headers.get('x-om-webhook-timestamp') ?? '';
  const signature = request.headers.get('x-om-webhook-signature') ?? '';
  if (!timestamp || !signature || !validSignature(secret, timestamp, raw, signature)) {
    return NextResponse.json({ error: 'Ungültige Signatur' }, { status: 401 });
  }

  let event: Event;
  try { event = JSON.parse(raw) as Event; } catch { return NextResponse.json({ error: 'Ungültiges JSON' }, { status: 400 }); }

  const db = createAdminClient();
  await db.from('bt_webhook_events').insert({ type: event.type ?? 'unknown', payload: event });
  // Zeigt im Tool, ob der Webhook ankommt (Alarme „Fan wartet“ sind nur damit live).
  await db.from('bt_sync_state').upsert({ key: 'webhook:last', value: { at: new Date().toISOString(), type: event.type ?? 'unknown' }, updated_at: new Date().toISOString() }, { onConflict: 'key' });

  const creatorFor = async (account: Account | undefined) => {
    if (!account?.platform_account_id || !account.platform) return null;
    const { data } = await db.from('bt_creators').select('om_account_id')
      .eq('platform', account.platform.toLowerCase())
      .eq('platform_account_id', String(account.platform_account_id))
      .maybeSingle();
    return data?.om_account_id as number | undefined ?? null;
  };
  const saveFan = async (accountId: number, fanId: string, username: string | null, customName: string | null) => {
    if (!username && !customName) return;
    await db.from('bt_fans').upsert({
      // Nur bekannte Namen schreiben: ein leeres Feld im Webhook löscht sonst den gespeicherten Namen.
      om_account_id: accountId, fan_id: fanId, ...(username ? { username } : {}), ...(customName ? { custom_name: customName } : {}), updated_at: new Date().toISOString(),
    }, { onConflict: 'om_account_id,fan_id' });
  };

  // Käufe und Trinkgeld werden hier nur gemeldet; gespeichert werden sie weiter vom Abgleich.
  let fanEventAccount: number | null = null;
  if (event.type === 'fans.ppv.purchased' || event.type === 'fans.tip.received') {
    const p = event.payload as { fan_id?: string; fan_username?: string | null; fan_custom_name?: string | null; account?: Account };
    fanEventAccount = await creatorFor(p.account);
    if (fanEventAccount && p.fan_id) await saveFan(fanEventAccount, String(p.fan_id), p.fan_username ?? null, p.fan_custom_name ?? null);
  }

  if (event.type === 'fans.subscription.new_subscriber') {
    const p = (event as Extract<Event, { type: 'fans.subscription.new_subscriber' }>).payload;
    const accountId = await creatorFor(p.account);
    fanEventAccount = accountId;
    if (accountId) {
      const now = new Date().toISOString();
      await saveFan(accountId, String(p.fan_id), p.fan_username, p.fan_custom_name);
      // Platzhalter, bis der nächste Sync den genauen Abo-Zeitpunkt von OnlyMonsters liefert.
      await db.from('bt_subscriptions').upsert({
        om_account_id: accountId, fan_id: String(p.fan_id), subscribed_at: now, action: 'webhook', synced_at: now,
      }, { onConflict: 'om_account_id,fan_id,subscribed_at' });
      await db.from('bt_welcome_status').upsert({
        om_account_id: accountId, fan_id: String(p.fan_id), subscribed_at: now, status: 'no_message', checked_at: now,
      }, { onConflict: 'om_account_id,fan_id' });
    }
  }

  if (event.type === 'chat.message') {
    const p = (event as Extract<Event, { type: 'chat.message' }>).payload;
    const accountId = await creatorFor(p.account);
    await markState(db, CHAT_LIVE_KEY);
    const m = p.message;
    if (accountId && m?.fan_id) {
      const fanId = String(m.fan_id);
      await saveFan(accountId, fanId, m.fan_username, m.fan_custom_name);
      // Chat-Stand für Alarme („Fan wartet seit X Min.“): wer schrieb zuletzt.
      const fromFan = String(m.from_id) === fanId;
      const at = m.created_at || new Date().toISOString();
      const { data: state } = await db.from('bt_chat_state').select('last_fan_msg_at, last_our_msg_at')
        .eq('om_account_id', accountId).eq('fan_id', fanId).maybeSingle();
      const later = (a: string | null | undefined) => !a || Date.parse(at) > Date.parse(a);
      await db.from('bt_chat_state').upsert({
        om_account_id: accountId, fan_id: fanId,
        last_fan_msg_at: fromFan && later(state?.last_fan_msg_at) ? at : state?.last_fan_msg_at ?? null,
        last_our_msg_at: !fromFan && later(state?.last_our_msg_at) ? at : state?.last_our_msg_at ?? null,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'om_account_id,fan_id' });
      const { data: status } = await db.from('bt_welcome_status').select('status, subscribed_at, welcome_sent_at')
        .eq('om_account_id', accountId).eq('fan_id', fanId).maybeSingle();
      if (status && status.status !== 'replied' && Date.parse(m.created_at) >= Date.parse(status.subscribed_at) - 120_000) {
        const incoming = String(m.from_id) === fanId;
        await db.from('bt_welcome_status').update(incoming
          ? { status: 'replied', first_fan_reply_at: m.created_at, checked_at: new Date().toISOString() }
          : {
            status: status.status === 'no_message' ? 'unseen' : status.status,
            welcome_sent_at: status.welcome_sent_at ?? m.created_at,
            last_outgoing_at: m.created_at,
            checked_at: new Date().toISOString(),
          })
          .eq('om_account_id', accountId).eq('fan_id', fanId);
      }
    }
  }

  after(async () => {
    try {
      if (fanEventAccount) await telegramFanEvent(db, event.type, event.payload as Record<string, unknown>, fanEventAccount);
      await telegramSweep(db);
    } catch (e) {
      console.error('telegram', e instanceof Error ? e.message : e);
    }
  });
  return NextResponse.json({ ok: true });
}
