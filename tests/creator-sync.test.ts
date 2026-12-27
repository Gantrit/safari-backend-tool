import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catchUpDays, planCreators, rangeStart, type StoredCreator } from '../lib/creator-sync.ts';

const stored = (id: number, pid: string, over: Partial<StoredCreator> = {}): StoredCreator => ({
  om_account_id: id, platform: 'onlyfans', platform_account_id: pid, active: true, updated_at: '2026-12-23T03:00:00Z', ...over,
});
const acc = (id: number, pid: string | number, platform = 'OnlyFans') => ({ id, platform, platform_account_id: pid });

test('reconnected account under a new OM id is moved, not inserted twice', () => {
  const p = planCreators([acc(74077, 1), acc(93001, 21463567)], [stored(74077, '1'), stored(92597, '21463567', { active: false })]);
  assert.deepEqual(p.rekey, [{ from: 92597, to: 93001 }]);
  assert.equal(p.accounts.length, 2);
  assert.equal(new Date(p.resumeFrom.get(93001)!).toISOString(), '2026-12-21T03:00:00.000Z');
  assert.equal(p.resumeFrom.has(74077), false);
});

test('unchanged, new and same-id-returning creators need no move', () => {
  const p = planCreators([acc(1, 'a'), acc(2, 'b'), acc(3, 'c')], [stored(1, 'a'), stored(3, 'c', { active: false })]);
  assert.deepEqual(p.rekey, []);
  assert.deepEqual([...p.resumeFrom.keys()], [3]);
});

test('same platform id on another platform is a different creator', () => {
  assert.deepEqual(planCreators([acc(5, 'a', 'fansly')], [stored(1, 'a')]).rekey, []);
});

test('old and new connection listed together: the newest wins once', () => {
  const p = planCreators([acc(9, 'a'), acc(1, 'a')], [stored(1, 'a')]);
  assert.deepEqual(p.accounts.map(a => a.id), [9]);
  assert.deepEqual(p.rekey, [{ from: 1, to: 9 }]);
});

test('a run after failed days reaches back before the last good run', () => {
  const now = Date.parse('2026-12-27T03:00:14Z');
  assert.equal(catchUpDays(3, '2026-12-24T03:00:13Z', now), 5);
  assert.equal(catchUpDays(3, '2026-12-26T03:00:13Z', now), 3);
  assert.equal(catchUpDays(2, null, now), 2);
  assert.equal(catchUpDays(2, '2025-01-01T00:00:00Z', now), 45);
});

test('range start uses the earlier of default and resume point, capped', () => {
  const now = Date.parse('2026-12-27T00:00:00Z');
  const start = Date.parse('2026-12-24T00:00:00Z');
  assert.equal(rangeStart(start, undefined, now), '2026-12-24T00:00:00.000Z');
  assert.equal(rangeStart(start, Date.parse('2026-12-21T00:00:00Z'), now), '2026-12-21T00:00:00.000Z');
  assert.equal(rangeStart(start, Date.parse('2025-12-21T00:00:00Z'), now), '2026-11-12T00:00:00.000Z');
});
