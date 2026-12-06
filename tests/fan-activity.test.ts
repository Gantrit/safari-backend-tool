import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastActiveAt, lastChatOf, mergeChatState, pickChatsToRefresh } from '../lib/insights.ts';
import { compactAge } from '../lib/time.ts';

const now = Date.parse('2026-12-06T02:00:00Z');
const min = 60_000;

test('active chats: never-read first, fresh ones skipped, ties by spend', () => {
  const updated = new Map([['a', now - 5 * min], ['b', now - 60 * min], ['c', now - 60 * min]]);
  const spent = new Map([['b', 10], ['c', 900], ['d', 5], ['e', 50]]);
  assert.deepEqual(pickChatsToRefresh(['a', 'b', 'c', 'd', 'e', 'e'], updated, spent, now, 15), ['e', 'd', 'c', 'b']);
});

test('last chat = last message from the fan, our own messages do not count', () => {
  assert.deepEqual(lastChatOf({ last_fan_msg_at: '2026-12-05T10:00:00Z' }), { kind: 'at', iso: '2026-12-05T10:00:00Z' });
  assert.deepEqual(lastChatOf(undefined), { kind: 'pending' });
  assert.deepEqual(lastChatOf({ last_fan_msg_at: null, fan_scan_at: null }), { kind: 'pending' });
  assert.deepEqual(lastChatOf({ last_fan_msg_at: null, fan_scan_at: '2026-12-06T00:00:00Z', scanned_from: '2026-09-01T00:00:00Z', scan_complete: false }), { kind: 'older', iso: '2026-09-01T00:00:00Z' });
  assert.deepEqual(lastChatOf({ last_fan_msg_at: null, fan_scan_at: '2026-12-06T00:00:00Z', scanned_from: '2026-09-01T00:00:00Z', scan_complete: true }), { kind: 'never' });
});

test('a short re-read never wipes an older known fan message', () => {
  const prev = { last_fan_msg_at: '2026-11-20T10:00:00Z', last_our_msg_at: '2026-11-21T10:00:00Z', last_ppv_sent_at: '2026-11-21T10:00:00Z', last_ppv_price: 20 };
  const next = { last_fan_msg_at: null, last_our_msg_at: '2026-12-05T10:00:00Z', last_ppv_sent_at: null, last_ppv_price: null };
  assert.deepEqual(mergeChatState(prev, next), { last_fan_msg_at: '2026-11-20T10:00:00Z', last_our_msg_at: '2026-12-05T10:00:00Z', last_ppv_sent_at: '2026-11-21T10:00:00Z', last_ppv_price: 20 });
  const newer = { ...next, last_fan_msg_at: '2026-12-05T11:00:00Z', last_ppv_sent_at: '2026-12-05T09:00:00Z', last_ppv_price: 30 };
  assert.deepEqual(mergeChatState(prev, newer), { ...newer });
  assert.deepEqual(mergeChatState(null, next), next);
});

test('compact ages: 35m, 5h, 2d, 1w, 1mo, 1y', () => {
  const m = 60_000, d = 86400_000;
  assert.equal(compactAge(35 * m), '35m');
  assert.equal(compactAge(5 * 60 * m + 10 * m), '5h');
  assert.equal(compactAge(2 * d + 3 * 3600_000), '2d');
  assert.equal(compactAge(9 * d), '1w');
  assert.equal(compactAge(45 * d), '1mo');
  assert.equal(compactAge(400 * d), '1y');
  assert.equal(compactAge(-5), '0m');
});

test('last active ignores our messages and auto-renewals', () => {
  const f = { last_purchase_at: '2026-12-01T10:00:00Z', last_join_at: '2026-11-20T10:00:00Z' };
  assert.equal(lastActiveAt(f, { last_fan_msg_at: '2026-12-04T09:00:00Z' }), '2026-12-04T09:00:00Z');
  assert.equal(lastActiveAt(f, undefined), '2026-12-01T10:00:00Z');
  assert.equal(lastActiveAt({ last_purchase_at: null, last_join_at: null }, { last_fan_msg_at: null }), null);
});
