import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fanLabel, fanNameQueue, nameIsStale } from '../lib/fan-name-queue.ts';

const now = Date.parse('2026-12-27T12:00:00Z');
const ago = (h: number) => new Date(now - h * 3600_000).toISOString();

test('the name given by the chatters wins over the OnlyFans username', () => {
  assert.equal(fanLabel({ custom_name: 'Paul', username: 'paulb' }, '1'), 'Paul');
  assert.equal(fanLabel({ custom_name: '  ', username: 'paulb' }, '1'), '@paulb');
  assert.equal(fanLabel({ custom_name: null, username: null }, '1'), 'Fan 1');
  assert.equal(fanLabel(undefined, '1'), 'Fan 1');
});

test('names go stale after the given hours', () => {
  assert.equal(nameIsStale(undefined, now, 24), true);
  assert.equal(nameIsStale(ago(25), now, 24), true);
  assert.equal(nameIsStale(ago(23), now, 24), false);
});

test('queue: new subs, unnamed buyers of all creators by spend, active chats, other subscribers, then old buyer names; no duplicates', () => {
  const known = new Map([['1:b2', ago(1)], ['1:b3', ago(24 * 8)], ['2:b4', ago(24 * 9)], ['1:a1', ago(21)], ['1:a2', ago(2)]]);
  const buyers = [['1:b1', 50], ['1:b2', 900], ['1:b3', 40], ['2:b4', 30], ['2:b5', 700]].map(([key, spent]) => ({ key: String(key), spent: Number(spent) }));
  assert.deepEqual(
    fanNameQueue({ fresh: ['2:n1', '1:b2'], buyers, active: ['1:a2', '1:a1', '1:b1', '2:a3'], subscribers: ['2:n1', '1:s1', '2:b5'], known }, now),
    ['2:n1', '2:b5', '1:b1', '2:a3', '1:a1', '1:s1', '2:b4', '1:b3'],
  );
});
