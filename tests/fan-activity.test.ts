import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastActiveAt, lastChatAt, pickChatsToRefresh } from '../lib/insights.ts';

const now = Date.parse('2026-12-06T02:00:00Z');
const min = 60_000;

test('active chats: never-read first, fresh ones skipped, ties by spend', () => {
  const updated = new Map([['a', now - 5 * min], ['b', now - 60 * min], ['c', now - 60 * min]]);
  const spent = new Map([['b', 10], ['c', 900], ['d', 5], ['e', 50]]);
  assert.deepEqual(pickChatsToRefresh(['a', 'b', 'c', 'd', 'e', 'e'], updated, spent, now, 15), ['e', 'd', 'c', 'b']);
});

test('last chat = newest message either way', () => {
  assert.equal(lastChatAt({ last_fan_msg_at: '2026-12-05T10:00:00Z', last_our_msg_at: '2026-12-05T11:00:00Z' }), '2026-12-05T11:00:00Z');
  assert.equal(lastChatAt({ last_fan_msg_at: null, last_our_msg_at: null }), null);
  assert.equal(lastChatAt(undefined), null);
});

test('last active ignores our messages and auto-renewals', () => {
  const f = { last_purchase_at: '2026-12-01T10:00:00Z', last_join_at: '2026-11-20T10:00:00Z' };
  assert.equal(lastActiveAt(f, { last_fan_msg_at: '2026-12-04T09:00:00Z' }), '2026-12-04T09:00:00Z');
  assert.equal(lastActiveAt(f, undefined), '2026-12-01T10:00:00Z');
  assert.equal(lastActiveAt({ last_purchase_at: null, last_join_at: null }, { last_fan_msg_at: null }), null);
});
