import { test } from 'node:test';
import assert from 'node:assert/strict';
import { welcomeQueue, type WelcomeCheck, type WelcomeSub } from '../lib/welcome-queue.ts';

const now = Date.parse('2026-12-27T12:00:00Z');
const ago = (h: number) => new Date(now - h * 3600_000).toISOString();
const sub = (fan: string, h: number): WelcomeSub => ({ om_account_id: 1, fan_id: fan, subscribed_at: ago(h) });
const chk = (fan: string, h: number, status: string, checked: number): WelcomeCheck => ({ ...sub(fan, h), status, checked_at: ago(checked) });
const fans = (r: { queue: WelcomeSub[] }) => r.queue.map(s => s.fan_id);

test('never checked subs first, also older than the recheck window, then the longest unchecked', () => {
  const r = welcomeQueue(
    [sub('old', 90), sub('new', 2), sub('a', 10), sub('b', 20)],
    [chk('a', 10, 'unseen', 3), chk('b', 20, 'seen', 8)], now, 48);
  assert.deepEqual(fans(r), ['new', 'old', 'b', 'a']);
  assert.equal(r.unchecked, 2);
});

test('replied, freshly checked and already checked subs outside the window are skipped', () => {
  const r = welcomeQueue(
    [sub('replied', 5), sub('fresh', 5), sub('past', 72)],
    [chk('replied', 5, 'replied', 4), chk('fresh', 5, 'unseen', 1), chk('past', 72, 'unseen', 60)], now, 48, 2 * 3600_000);
  assert.deepEqual(fans(r), []);
  assert.equal(r.replied, 1);
});

test('a fan who subscribed again is checked again, only for the newest sub', () => {
  const r = welcomeQueue([sub('x', 100), sub('x', 3)], [chk('x', 100, 'replied', 90)], now, 48);
  assert.deepEqual(r.queue, [sub('x', 3)]);
});
