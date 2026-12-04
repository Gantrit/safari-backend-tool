// Erfundene Testdaten für den Mock (keine echten Fans oder Creator).
export const MOCK_PASSWORD = 'mock-password';
export const USERS = [
  { id: 'u-admin', email: 'admin@test.local', password: MOCK_PASSWORD },
  { id: 'u-chatter', email: 'chatter@test.local', password: MOCK_PASSWORD },
  // Hat schon ein Login (wie aus dem Social Tracker), ist aber nicht im Team.
  { id: 'u-tracker', email: 'tracker@test.local', password: MOCK_PASSWORD },
];

const CREATORS = [
  { om_account_id: 101, platform: 'onlyfans', platform_account_id: '9001', username: 'creator_alpha', name: 'Alpha' },
  { om_account_id: 102, platform: 'onlyfans', platform_account_id: '9002', username: 'creator_bravo', name: 'Bravo' },
  { om_account_id: 103, platform: 'onlyfans', platform_account_id: '9003', username: 'creator_charlie', name: 'Charlie' },
];
const STATUSES = ['replied', 'seen', 'unseen', 'no_message', null];

export function seed() {
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const subs = [], welcome = [], fans = [], txs = [];
  let fan = 5000;
  // Alpha: viele Subs, Bravo: einige, Charlie: wenige; verteilt über die letzten 6 Tage, ein Teil heute.
  CREATORS.forEach((c, ci) => {
    const n = [23, 12, 5][ci];
    for (let i = 0; i < n; i++) {
      fan++;
      const at = now - (i % 4 === 0 ? (i + 1) * 20 * 60_000 : ((i % 6) + 1) * 86_400_000 - i * 60_000);
      const action = i % 5 === 3 ? 'return' : 'subscribe';
      subs.push({ id: subs.length + 1, om_account_id: c.om_account_id, fan_id: String(fan), subscribed_at: iso(at), expires_at: null, price_gross: i % 7 === 0 ? 9.99 : 0, regular_price_gross: 9.99, action, type: i % 7 === 0 ? 'regular' : 'promo' });
      const st = STATUSES[i % STATUSES.length];
      if (st) welcome.push({ om_account_id: c.om_account_id, fan_id: String(fan), subscribed_at: iso(at), status: st, first_fan_reply_at: st === 'replied' ? iso(at + 600_000) : null, last_chatter_id: i % 2 ? 1 : 2, checked_at: iso(now - 300_000), welcome_sent_at: iso(at + 60_000) });
      fans.push({ om_account_id: c.om_account_id, fan_id: String(fan), username: i % 3 ? `fan${fan}` : null, custom_name: i % 4 === 1 ? `VIP ${fan}` : null });
      txs.push({ id: `t${fan}`, om_account_id: c.om_account_id, fan_id: String(fan), amount: 10 + (i % 5) * 5, type: i % 2 ? 'Payment for message' : 'Tip from fan', status: 'done', occurred_at: iso(at + 3_600_000) });
    }
    // Verlängerungen zählen nicht als neue Subs.
    subs.push({ id: subs.length + 1, om_account_id: c.om_account_id, fan_id: '4999', subscribed_at: iso(now - 3_600_000), price_gross: 9.99, action: 'prolong', type: 'regular' });
  });
  return {
    bt_team_members: [
      { email: 'admin@test.local', name: 'Test Admin', role: 'admin', active: true, pages: null, created_at: '2026-12-01T00:00:00Z' },
      { email: 'chatter@test.local', name: 'Test Chatter', role: 'chatter', active: true, pages: null, created_at: '2026-12-02T00:00:00Z' },
    ],
    bt_creators: CREATORS.map(c => ({ ...c, active: true })),
    bt_om_members: [{ id: 1, name: 'Chatter One', custom_name: null }, { id: 2, name: 'Chatter Two', custom_name: 'C2' }],
    bt_subscriptions: subs,
    bt_welcome_status: welcome,
    bt_fans: fans,
    bt_transactions: txs,
    bt_sync_runs: [{ id: 1, kind: 'manual', status: 'ok', started_at: iso(now - 600_000), finished_at: iso(now - 590_000) }],
    bt_chatter_daily: [],
    bt_auto_message_snapshots: [],
  };
}
