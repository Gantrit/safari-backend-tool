// Erfundene Testdaten für den Mock (keine echten Fans oder Creator).
export const MOCK_PASSWORD = 'mock-password';
export const USERS = [
  { id: '00000000-0000-4000-8000-000000000001', email: 'admin@test.local', password: MOCK_PASSWORD },
  { id: '00000000-0000-4000-8000-000000000002', email: 'chatter@test.local', password: MOCK_PASSWORD },
  // Hat schon ein Login (wie aus dem Social Tracker), ist aber nicht im Team.
  { id: '00000000-0000-4000-8000-000000000003', email: 'tracker@test.local', password: MOCK_PASSWORD },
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
      // Namen sind frisch abgeglichen, nur 5001 fehlt: Sonst holt jeder Seitenaufruf im Hintergrund 40 Namen, einen pro Sekunde, und die Tests warten aufeinander.
      if (fan !== 5001) fans.push({ om_account_id: c.om_account_id, fan_id: String(fan), username: i % 3 ? `fan${fan}` : null, custom_name: i % 4 === 1 ? `VIP ${fan}` : null, updated_at: iso(now) });
      txs.push({ id: `t${fan}`, om_account_id: c.om_account_id, fan_id: String(fan), amount: 10 + (i % 5) * 5, type: i % 2 ? 'Payment for message' : 'Tip from fan', status: 'done', occurred_at: iso(at + 3_600_000) });
    }
    // Verlängerungen zählen nicht als neue Subs.
    subs.push({ id: subs.length + 1, om_account_id: c.om_account_id, fan_id: '4999', subscribed_at: iso(now - 3_600_000), price_gross: 9.99, action: 'prolong', type: 'regular' });
  });
  // Top Spenders: zwei Spender von heute (vor 2 Std., kurz nach Mitternacht 0:00 Uhr) mit geprüften Notizen.
  const today = Math.max(now - 2 * 3_600_000, dayStart(now));
  // 6001 (Alpha): $150 → alle Felder Pflicht, nur Name und Alter da. 6002 (Bravo): $40 → Grundfelder vollständig.
  txs.push({ id: 't6001', om_account_id: 101, fan_id: '6001', amount: 150, type: 'Payment for message', status: 'done', occurred_at: iso(today) });
  txs.push({ id: 't6002', om_account_id: 102, fan_id: '6002', amount: 40, type: 'Payment for message', status: 'done', occurred_at: iso(today) });
  fans.push({ om_account_id: 101, fan_id: '6001', username: 'bigtipper', custom_name: 'Big Tipper', updated_at: iso(now) }, { om_account_id: 102, fan_id: '6002', username: 'notesdone', custom_name: null, updated_at: iso(now) });
  return {
    bt_team_members: [
      { email: 'admin@test.local', name: 'Test Admin', role: 'admin', active: true, pages: null, created_at: '2026-12-01T00:00:00Z' },
      { email: 'chatter@test.local', name: 'Test Chatter', username: 'chatter', role: 'chatter', active: true, pages: null, created_at: '2026-12-02T00:00:00Z' },
    ],
    bt_creators: CREATORS.map(c => ({ ...c, active: true, archived: false })),
    bt_om_members: [{ id: 1, name: 'Chatter One', custom_name: null }, { id: 2, name: 'Chatter Two', custom_name: 'C2' }],
    bt_subscriptions: subs,
    bt_welcome_status: welcome,
    bt_fans: fans,
    bt_transactions: txs,
    bt_sync_runs: [{ id: 1, kind: 'manual', status: 'ok', started_at: iso(now - 600_000), finished_at: iso(now - 590_000) }],
    bt_chatter_daily: chatterDays(now),
    bt_auto_message_snapshots: [],
    // Leere Tabellen: Eine Tabelle, die hier fehlt, beantwortet der Mock mit 404 (Tippfehler fallen auf).
    bt_telegram_chats: [], bt_telegram_alerts: [], bt_webhook_events: [],
    link_clicks: [], onlymonster_tracking_links: [], social_accounts: [], social_metric_snapshots: [], subscriptions: [], sync_runs: [],
    bt_settings: [],
    bt_sync_state: [{ key: 'sales:quick', value: { at: iso(now) } }, { key: 'history:101', value: { earliest: iso(now - 90 * 86_400_000) } }, { key: 'active_fans:101', value: { at: iso(now), fan_ids: ['5002', '5003'] } }],
    bt_mass_messages: CREATORS.flatMap((c, ci) => [0, 1, 2].map(i => ({
      om_account_id: c.om_account_id, kind: i === 2 ? 'priority' : 'mass', id: `m${ci}${i}`, name: i === 2 ? `Campaign ${ci}` : null,
      text: ['hey babe, miss me? 😘', 'new set just dropped', 'only for my favs'][i], price_gross: i === 1 ? 15 : 0, status: 'done',
      created_at: iso(now - (i + 1) * 86_400_000), created_by_id: '1', targeted: null, sent: 1000 + ci * 200, viewed: i === 2 ? null : 10 + i * 20,
      replied: i === 2 ? 25 : null, purchased: i, purchased_gross: i * 15, synced_at: iso(now),
    }))),
    bt_chat_state: [
      { om_account_id: 101, fan_id: '5002', last_fan_msg_at: iso(now - 12 * 60_000), last_our_msg_at: iso(now - 30 * 60_000), last_ppv_sent_at: null, last_ppv_price: null },
      { om_account_id: 101, fan_id: '5003', last_fan_msg_at: iso(now - 7 * 60_000), last_our_msg_at: iso(now - 9 * 60_000), last_ppv_sent_at: iso(now - 9 * 60_000), last_ppv_price: 25 },
      { om_account_id: 102, fan_id: '5030', last_fan_msg_at: iso(now - 60_000), last_our_msg_at: iso(now - 30_000), last_ppv_sent_at: null, last_ppv_price: null },
      { om_account_id: 101, fan_id: '6001', last_fan_msg_at: iso(now - 5 * 3_600_000), last_our_msg_at: iso(now - 4 * 3_600_000), last_ppv_sent_at: null, last_ppv_price: null, last_chatter_id: 2, last_chatter_at: iso(now - 4 * 3_600_000) },
    ],
    bt_fan_notes_check: [
      ...welcome.filter(w => w.status === 'replied').slice(0, 3).map((w, i) => ({ om_account_id: w.om_account_id, fan_id: w.fan_id, filled: ['Name', 'Age'], missing: i ? ['From', 'Job', 'Relationship', 'Likes'] : [], note_count: 1, checked_at: iso(now - 3_600_000) })),
      { om_account_id: 101, fan_id: '6001', filled: ['Name', 'Age'], missing: ['Location', 'Likes', 'Preferences', 'Job', 'Relationship'], note_count: 1, checked_at: iso(now) },
      { om_account_id: 102, fan_id: '6002', filled: ['Name', 'Age', 'Location', 'Likes', 'Preferences'], missing: ['Job', 'Relationship'], note_count: 2, checked_at: iso(now) },
    ],
    bt_fan_summary: fanSummary(subs, txs),
    // Creator-Roster: Alpha hat zwei Accounts (wie Nina), Delta noch keinen, Old ist inaktiv.
    bt_creator_roster: [
      { slug: 'alpha', name: 'Alpha', alias: 'Angie', om_account_ids: [101, 102], active: true, sort: 10, mm_language: 'en', plan_due_dow: 4, team: 'Team 2', niche: 'Test niche' },
      { slug: 'charlie', name: 'Charlie', alias: null, om_account_ids: [103], active: true, sort: 20, mm_language: 'de', plan_due_dow: 0, team: null, niche: null },
      { slug: 'delta', name: 'Delta', alias: 'Dee', om_account_ids: [], active: true, sort: 30, mm_language: 'en', plan_due_dow: 0, team: null, niche: null },
      { slug: 'old', name: 'Oldie', alias: null, om_account_ids: [], active: false, sort: 90, mm_language: 'en', plan_due_dow: 0, team: null, niche: null },
    ],
    // Geplante MM von gestern, passt zur gesendeten Mass Message „hey babe, miss me? 😘“ (Alpha, gestern).
    bt_mm_plan: [
      { id: 'p1', creator_slug: 'alpha', day: berlinDay(now - 86_400_000), slot: 1, kind: 'picture', text: 'hey babe, miss me?', instruction: 'Selfie in bed, evening', duration: null, time_of_day: 'evening', price: null, status: 'ready', om_account_id: null, om_mass_id: null, created_by: 'admin@test.local', updated_by: 'admin@test.local', created_at: iso(now - 3 * 86_400_000), updated_at: iso(now - 3 * 86_400_000) },
    ],
    bt_mm_week: [],
    // Checklisten und Shift Reports (erfunden)
    bt_checklist_items: [
      { id: 'c1', audience: 'manager', sections: ['start', 'mid', 'end'], title: 'Open chats checked', title_de: null, per_chatter: false, sort: 10, active: true },
      { id: 'c2', audience: 'manager', sections: ['once'], title: 'Stat check', title_de: null, per_chatter: true, sort: 20, active: true },
      { id: 'c3', audience: 'chatter', sections: ['start'], title: 'Read the notes of the last shift', title_de: null, per_chatter: false, sort: 10, active: true },
    ],
    bt_checklist_marks: [],
    bt_shift_reports: [
      { id: 'd1', day: berlinDay(now - 86_400_000), shift: 1, creator_slug: 'charlie', gross: 200, net: 160, mm_replies: 5, chat_engagements: null, ppvs_sent: 10, ppvs_unlocked: 4, needs: 'More voice notes', buyers: 'fan5030', notes: '', created_by: 'admin@test.local', created_at: iso(now - 80_000_000), updated_by: 'admin@test.local', updated_at: iso(now - 80_000_000) },
    ],
    // Scripts-Modul (erfunden)
    bt_scripts: [
      { id: 'e1', title: 'Test evening', category: 'sales', creator_slug: null, language: 'en', setting: 'Test room', sort: 10, active: true, steps: [
        { kind: 'text', message: 'Hey {name}, how was your day?', media: '', duration: '', price: null },
        { kind: 'ppv', message: 'First test video', media: 'Test clip 1', duration: '1 min', price: 10 },
        { kind: 'ppv', message: 'Second test video with a testword', media: 'Test clip 2', duration: '2 min', price: 25 }] },
      { id: 'e2', title: 'Test welcome', category: 'welcome', creator_slug: 'alpha', language: 'de', setting: '', sort: 20, active: true, steps: [{ kind: 'text', message: 'Hallo {name}', media: '', duration: '', price: null }] },
      { id: 'e3', title: 'Test hidden', category: 'sales', creator_slug: null, language: 'en', setting: '', sort: 30, active: false, steps: [{ kind: 'text', message: 'Old', media: '', duration: '', price: null }] },
    ],
    bt_script_entries: [
      { id: 'f1', kind: 'reply', title: 'Too expensive', body: 'No problem {name}, take your time.\n\nWhat would suit you better?', language: 'en', sort: 10, active: true },
      { id: 'f2', kind: 'guide', title: 'How to start', body: 'Say hello first.', language: 'en', sort: 10, active: true },
      { id: 'f3', kind: 'word', title: 'testword', body: 'Only for the test', language: 'en', sort: 10, active: true },
    ],
    bt_fan_notes: [
      { id: 'a1', om_account_id: 101, fan_id: '5002', source: 'ai', om_note_id: null, title: 'AI summary', note: 'Name: Mike\nJob: Nurse\n\nLikes gym pics.', summary: 'Regular buyer, likes gym pics.', fields: [{ label: 'Name', value: 'Mike' }, { label: 'Job', value: 'Nurse' }, { label: 'Avoid', value: '' }], pinned: false, created_by: 'admin@test.local', message_count: 42, created_at: iso(now - 3_600_000), updated_at: iso(now - 3_600_000), collected_at: iso(now - 3_600_000) },
      { id: 'o1', om_account_id: 101, fan_id: '5002', source: 'om', om_note_id: 'n7', title: 'Likes', note: 'Feet, gym pics', summary: null, fields: null, pinned: true, created_by: null, message_count: null, created_at: iso(now - 2 * 86_400_000), updated_at: iso(now - 2 * 86_400_000), collected_at: iso(now - 86_400_000) },
      { id: 'o2', om_account_id: 102, fan_id: '5030', source: 'om', om_note_id: 'n8', title: null, note: 'Birthday 12.01., works night shifts', summary: null, fields: null, pinned: false, created_by: null, message_count: null, created_at: iso(now - 5 * 86_400_000), updated_at: iso(now - 5 * 86_400_000), collected_at: iso(now - 86_400_000) },
    ],
  };
}

/** Letzte Mitternacht in Berlin (auf die Minute genau reicht hier). */
const dayStart = (ms) => {
  const [h, m] = new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
  return ms - (h * 60 + m) * 60_000 - (ms % 60_000);
};
const berlinDay = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });

// Ersatz für die View bt_fan_summary (Ausgaben je Fan aus Transaktionen und Abos).
function fanSummary(subs, txs) {
  const map = new Map();
  const get = (acc, fan) => { const k = `${acc}:${fan}`; if (!map.has(k)) map.set(k, { om_account_id: acc, fan_id: fan, total: 0, sales: 0, tips: 0, sales_count: 0, last_tx_at: null, last_sale_at: null, first_purchase_at: null, first_sub_at: null, last_sub_at: null, expires_at: null, last_sub_type: null, last_sub_action: null, last_sub_price: null, spent: 0, last_purchase_at: null, last_join_at: null, first_sub_is_return: null }); return map.get(k); };
  for (const t of txs) {
    const f = get(t.om_account_id, t.fan_id);
    f.total += t.amount;
    if (/^tip/i.test(t.type)) f.tips += t.amount; else { f.sales += t.amount; f.sales_count++; f.last_sale_at = !f.last_sale_at || t.occurred_at > f.last_sale_at ? t.occurred_at : f.last_sale_at; }
    f.spent = f.sales + f.tips;
    f.last_tx_at = !f.last_tx_at || t.occurred_at > f.last_tx_at ? t.occurred_at : f.last_tx_at;
    f.first_purchase_at = !f.first_purchase_at || t.occurred_at < f.first_purchase_at ? t.occurred_at : f.first_purchase_at;
    f.last_purchase_at = !f.last_purchase_at || t.occurred_at > f.last_purchase_at ? t.occurred_at : f.last_purchase_at;
  }
  for (const s of subs) {
    const f = get(s.om_account_id, s.fan_id);
    if (!f.first_sub_at || s.subscribed_at < f.first_sub_at) Object.assign(f, { first_sub_at: s.subscribed_at, first_sub_is_return: s.action === 'return' });
    if (['subscribe', 'return'].includes(s.action) && (!f.last_join_at || s.subscribed_at > f.last_join_at)) f.last_join_at = s.subscribed_at;
    if (!f.last_sub_at || s.subscribed_at > f.last_sub_at) Object.assign(f, { last_sub_at: s.subscribed_at, expires_at: s.expires_at ?? null, last_sub_type: s.type, last_sub_action: s.action, last_sub_price: s.price_gross });
  }
  // Ein Wal ohne PPV seit Langem, damit die Liste „Big Spender ohne PPV“ etwas zeigt.
  map.set('101:4000', { om_account_id: 101, fan_id: '4000', total: 1200, sales: 900, tips: 300, sales_count: 12, last_tx_at: new Date(Date.now() - 50 * 86_400_000).toISOString(), last_sale_at: new Date(Date.now() - 50 * 86_400_000).toISOString(), first_purchase_at: null, first_sub_at: null, last_sub_at: null, expires_at: new Date(Date.now() + 10 * 86_400_000).toISOString(), last_sub_type: 'regular', last_sub_action: 'prolong', last_sub_price: 9.99, spent: 1200, last_purchase_at: new Date(Date.now() - 50 * 86_400_000).toISOString(), last_join_at: null, first_sub_is_return: null });
  return [...map.values()];
}

// Chatter-Kennzahlen für die letzten 3 Tage (zwei Chatter).
function chatterDays(now) {
  const out = [];
  for (let d = 0; d < 3; d++) {
    const day = new Date(now - d * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });
    out.push({ day, user_id: 1, metrics: { user_id: 1, messages_count: 300, paid_messages_count: 4, sold_messages_count: 1, sold_messages_price_sum: 25, tips_amount_sum: 10, reply_time_sum_sec: 4000, reply_time_count: 40, chats_count: 30, ai_generated_messages_count: 20 } });
    out.push({ day, user_id: 2, metrics: { user_id: 2, messages_count: 200, paid_messages_count: 14, sold_messages_count: 5, sold_messages_price_sum: 120, tips_amount_sum: 0, reply_time_sum_sec: 1200, reply_time_count: 40, chats_count: 25 } });
  }
  return out;
}
