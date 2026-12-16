import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_TARGETS } from '../lib/targets.ts';
import { buildFindings, conversion, fanAlerts, priorityScore, revenueSplit, segmentOf, sourceOf, topSpenders, weekStart, weeklyCohorts, welcomeAlerts, type InsightInput } from '../lib/insights.ts';

const now = Date.parse('2026-12-05T18:00:00Z');
const T = DEFAULT_TARGETS;

test('week starts on Monday', () => {
  assert.equal(weekStart('2026-12-05'), '2026-11-30');
  assert.equal(weekStart('2026-11-30'), '2026-11-30');
  assert.equal(weekStart('2026-12-06'), '2026-11-30');
});

test('conversion counts buyers within the window, ignores subscription payments', () => {
  const subs = [
    { om_account_id: 1, fan_id: 'a', subscribed_at: '2026-11-20T10:00:00Z', expires_at: '2026-12-20T00:00:00Z', action: 'subscribe', type: 'promo' },
    { om_account_id: 1, fan_id: 'b', subscribed_at: '2026-11-20T10:00:00Z', expires_at: '2026-11-30T00:00:00Z', action: 'subscribe', type: 'promo' },
    { om_account_id: 1, fan_id: 'c', subscribed_at: '2026-11-20T10:00:00Z', action: 'subscribe', type: 'promo' },
  ];
  const txs = [
    { om_account_id: 1, fan_id: 'a', amount: 150, type: 'Payment for message', occurred_at: '2026-11-21T10:00:00Z' },
    { om_account_id: 1, fan_id: 'b', amount: 9.99, type: 'Recurring subscription', occurred_at: '2026-11-21T10:00:00Z' },
    { om_account_id: 1, fan_id: 'c', amount: 5, type: 'Tip from', occurred_at: '2026-12-01T10:00:00Z' },
  ];
  const c = conversion(subs, txs, { days: 7, bigMin: 100, lowMax: 10, now });
  assert.equal(c.subs, 3);
  assert.equal(c.buyers, 1); // c bought after 11 days
  assert.equal(c.big, 1);
  assert.equal(c.low, 1);
  assert.equal(c.revenue, 155);
  assert.equal(c.active, 1);
  assert.equal(c.expired, 1);
  assert.deepEqual(c.firstBuyHours, [24]);
  const weeks = weeklyCohorts(subs, txs, iso => iso.slice(0, 10), { days: 7, bigMin: 100, lowMax: 10, now });
  assert.equal(weeks.length, 1);
  assert.equal(weeks[0].week, '2026-11-16');
  assert.equal(weeks[0].maturing, false);
});

test('revenue split by source and new vs old subs', () => {
  const first = new Map([['1:a', '2026-11-25T00:00:00Z'], ['1:b', '2026-06-01T00:00:00Z']]);
  const r = revenueSplit([
    { om_account_id: 1, fan_id: 'a', amount: 50, type: 'Payment for message', occurred_at: '2026-12-01T00:00:00Z' },
    { om_account_id: 1, fan_id: 'b', amount: 20, type: 'Tip from', occurred_at: '2026-12-01T00:00:00Z' },
    { om_account_id: 1, fan_id: 'x', amount: 10, type: 'Recurring subscription', occurred_at: '2026-12-01T00:00:00Z' },
  ], first, 30);
  assert.equal(r.fresh, 50);
  assert.equal(r.old, 30);
  assert.equal(r.bySource.messages.total, 50);
  assert.equal(r.bySource.tips.old, 20);
  assert.equal(sourceOf('Post purchase'), 'posts');
  assert.equal(sourceOf(null), 'other');
});

test('top spenders sum PPV and tips per fan', () => {
  const top = topSpenders([
    { om_account_id: 1, fan_id: 'a', amount: 50, type: 'Payment for message', occurred_at: '2026-12-01T00:00:00Z' },
    { om_account_id: 1, fan_id: 'a', amount: 20, type: 'Tip from', occurred_at: '2026-12-02T00:00:00Z' },
    { om_account_id: 1, fan_id: 'b', amount: 60, type: 'Payment for message', occurred_at: '2026-12-01T00:00:00Z' },
    { om_account_id: 1, fan_id: 'c', amount: 99, type: 'Recurring subscription', occurred_at: '2026-12-01T00:00:00Z' },
  ]);
  assert.deepEqual(top.map(t => [t.fan_id, t.total]), [['a', 70], ['b', 60]]);
  assert.equal(top[0].last, '2026-12-02T00:00:00Z');
});

test('segments and priority', () => {
  const base = { total: 0, sales: 0, tips: 0, last_sub_type: 'promo', last_sub_price: 0 };
  assert.equal(segmentOf({ ...base, sales: 900 }, T), 'whale');
  assert.equal(segmentOf({ ...base, sales: 90, tips: 20 }, T), 'big');
  assert.equal(segmentOf({ ...base, tips: 5 }, T), 'buyer');
  assert.equal(segmentOf(base, T), 'trial');
  assert.equal(segmentOf({ ...base, last_sub_type: 'regular' }, T), 'nonbuyer');
  const waiting = priorityScore({ sales: 10, tips: 0 }, { noPpvDays: 1, waitingMin: 12, activeChat: false }, T);
  const whale = priorityScore({ sales: 1000, tips: 0 }, { noPpvDays: 60, waitingMin: null, activeChat: false }, T);
  const small = priorityScore({ sales: 10, tips: 0 }, { noPpvDays: 1, waitingMin: null, activeChat: false }, T);
  assert.ok(waiting > small && whale > small);
});

test('fan waiting alerts: only when the fan wrote last, PPV threshold separate', () => {
  const at = (min: number) => new Date(now - min * 60_000).toISOString();
  const alerts = fanAlerts([
    { om_account_id: 1, fan_id: 'a', last_fan_msg_at: at(12), last_our_msg_at: at(20), last_ppv_sent_at: null, last_ppv_price: null },
    { om_account_id: 1, fan_id: 'b', last_fan_msg_at: at(12), last_our_msg_at: at(5), last_ppv_sent_at: null, last_ppv_price: null },
    { om_account_id: 1, fan_id: 'c', last_fan_msg_at: at(6), last_our_msg_at: at(8), last_ppv_sent_at: at(8), last_ppv_price: 25 },
    { om_account_id: 1, fan_id: 'd', last_fan_msg_at: at(2), last_our_msg_at: null, last_ppv_sent_at: null, last_ppv_price: null },
    { om_account_id: 1, fan_id: 'e', last_fan_msg_at: at(60 * 30), last_our_msg_at: null, last_ppv_sent_at: null, last_ppv_price: null },
  ], T, now);
  assert.deepEqual(alerts.map(a => [a.fan_id, a.kind, a.level]), [['a', 'fan_waiting', 'bad'], ['c', 'ppv_waiting', 'warn']]);
  assert.equal(alerts[1].extra?.price, 25);
});

test('welcome alerts: missing welcome for first-time subs, seen without follow-up', () => {
  const at = (min: number) => new Date(now - min * 60_000).toISOString();
  const row = (fan: string, status: string, subMin: number, followups: number | null = 0) => ({ om_account_id: 1, fan_id: fan, subscribed_at: at(subMin), status, welcome_sent_at: status === 'no_message' ? null : at(subMin - 1), last_outgoing_at: null, followups, first_fan_reply_at: null, last_chatter_id: null });
  const alerts = welcomeAlerts([row('a', 'no_message', 30), row('b', 'no_message', 5), row('c', 'no_message', 30), row('d', 'seen', 120), row('e', 'seen', 120, 2)], new Set(['1:a', '1:b', '1:d', '1:e']), T, now);
  assert.deepEqual(alerts.map(a => [a.fan_id, a.kind]), [['a', 'welcome_missing'], ['d', 'seen_no_followup']]);
});

test('findings compare against targets and sort the worst first', () => {
  const input: InsightInput = {
    welcome: [{ creator: 'Alana', id: 1, subs: 300, checked: 300, replied: 3, noMessage: 4, seenNoFollowup: 2 }, { creator: 'Nina', id: 2, subs: 40, checked: 40, replied: 16, noMessage: 0, seenNoFollowup: 0 }],
    mass: [{ creator: 'Alana', id: 1, sent: 10000, viewed: 50, purchased: 2, revenue: 40, count: 3, viewedKnown: 10000 }],
    scripts: [{ creator: 'Alana', id: 1, text: 'hey you', sent: 500, purchased: 4, revenue: 80, viewed: 10, kind: 'mass' }, { creator: 'Alana', id: 1, text: 'nope', sent: 500, purchased: 0, revenue: 0, viewed: 1, kind: 'mass' }],
    trial: [{ creator: 'Alana', id: 1, subs: 100, buyers: 3 }],
    chatters: [{ name: 'JC', id: 9, shifts: 5, ppvSent: 10, ppvSold: 1, replySum: 229 * 20, replyCount: 20, revenue: 300 }],
    whalesNoPpv: 4,
    notes: { total: 10, complete: 3, checked: 10 },
    revenue: { now: 500, prev: 1000 },
    newSubs: { now: 300, prev: 280 },
  };
  const f = buildFindings(input, T);
  const codes = f.map(x => x.code);
  for (const c of ['welcome_rate_low', 'welcome_rate_ok', 'welcome_missing', 'welcome_no_followup', 'mass_view_low', 'mass_buy_low', 'script_best', 'script_zero', 'trial_low', 'chatter_slow', 'chatter_few_ppv', 'chatter_low_buy', 'whales_no_ppv', 'notes_incomplete', 'revenue_down']) {
    assert.ok(codes.includes(c), `missing ${c}`);
  }
  assert.equal(f[0].level, 'bad');
  assert.equal(f.at(-1)!.level, 'ok');
  const w = f.find(x => x.code === 'welcome_rate_low')!;
  assert.equal(w.p.rate, 1);
  assert.equal(w.level, 'bad');
});

test('alerts to-do: red first, then by kind, then spend, then longest waiting', async () => {
  const { sortTodos, todoTypeOf } = await import('../lib/insights.ts');
  const list = [
    { id: 'whale', kind: 'whale_no_ppv' as const, level: 'warn' as const, minutes: 90000 },
    { id: 'welcome-red', kind: 'welcome_missing' as const, level: 'bad' as const, minutes: 200 },
    { id: 'wait-small', kind: 'fan_waiting' as const, level: 'warn' as const, minutes: 8 },
    { id: 'wait-big', kind: 'fan_waiting' as const, level: 'warn' as const, minutes: 6 },
    { id: 'ppv', kind: 'ppv_waiting' as const, level: 'warn' as const, minutes: 6 },
    { id: 'notes', kind: 'notes_missing' as const, level: 'bad' as const, minutes: 600 },
  ];
  const spent: Record<string, number> = { 'wait-big': 500, 'wait-small': 5 };
  // Notizen (auch „bad“ bei Big Spendern) kommen ans Ende: niemand wartet auf eine Antwort.
  assert.deepEqual(sortTodos(list, a => spent[a.id] ?? 0).map(a => a.id), ['welcome-red', 'ppv', 'wait-big', 'wait-small', 'whale', 'notes']);
  assert.equal(todoTypeOf('ppv_waiting'), 'reply');
  assert.equal(todoTypeOf('notes_missing'), 'notes');
});
