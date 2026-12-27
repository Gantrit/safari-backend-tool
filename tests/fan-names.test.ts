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

test('queue: unnamed buyers by spend, active chats, unnamed subscribers, then old buyer names; no duplicates', () => {
  const known = new Map([['b2', ago(1)], ['b3', ago(24 * 8)], ['b4', ago(24 * 9)], ['a1', ago(21)], ['a2', ago(2)]]);
  assert.deepEqual(
    fanNameQueue({ buyers: ['b1', 'b2', 'b3', 'b4', 'b5'], active: ['a2', 'a1', 'b1', 'a3'], subscribers: ['s1', 'b2', 'b5'], known }, now),
    ['b1', 'b5', 'a3', 'a1', 's1', 'b4', 'b3'],
  );
});
