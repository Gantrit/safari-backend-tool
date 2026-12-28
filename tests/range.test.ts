import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inRange, previousRange, resolveRange } from '../lib/range.ts';

const TZ = 'Europe/Berlin';
// Freitag, 04.12.2026, 03:15 Berlin (02:15 UTC)
const NOW = Date.parse('2026-12-04T02:15:00Z');

test('today starts at 0:00 Berlin', () => {
  const r = resolveRange({}, NOW, TZ);
  assert.equal(r.fromIso, '2026-12-03T23:00:00.000Z');
  assert.equal(r.hourly, true);
  assert.deepEqual(r.days, ['2026-12-04']);
});

test('yesterday is the full previous Berlin day', () => {
  const r = resolveRange({ range: 'yesterday' }, NOW, TZ);
  assert.equal(r.fromIso, '2026-12-02T23:00:00.000Z');
  assert.equal(r.toIso, '2026-12-03T22:59:59.999Z');
});

test('this week starts Monday, last week is Monday to Sunday', () => {
  assert.equal(resolveRange({ range: 'this_week' }, NOW, TZ).fromDay, '2026-11-30');
  const last = resolveRange({ range: 'last_week' }, NOW, TZ);
  assert.deepEqual([last.fromDay, last.toDay], ['2026-11-23', '2026-11-29']);
});

test('months and rolling ranges', () => {
  const lm = resolveRange({ range: 'last_month' }, NOW, TZ);
  assert.deepEqual([lm.fromDay, lm.toDay], ['2026-11-01', '2026-11-30']);
  assert.equal(resolveRange({ range: 'this_month' }, NOW, TZ).fromDay, '2026-12-01');
  assert.equal(resolveRange({ range: '7d' }, NOW, TZ).days.length, 7);
  assert.equal(resolveRange({ range: '30d' }, NOW, TZ).fromDay, '2026-11-05');
});

test('custom range is ordered and capped at today', () => {
  const r = resolveRange({ range: 'custom', from: '2026-12-10', to: '2026-12-01' }, NOW, TZ);
  assert.deepEqual([r.fromDay, r.toDay], ['2026-12-01', '2026-12-04']);
  assert.equal(resolveRange({ range: 'bogus' }, NOW, TZ, '7d').key, '7d');
});

test('previous range has the same length', () => {
  const p = previousRange(resolveRange({ range: '7d' }, NOW, TZ), TZ);
  assert.deepEqual([p.fromDay, p.toDay], ['2026-11-21', '2026-11-27']);
});

test('impossible days in the address fall back instead of breaking the page', () => {
  const r = resolveRange({ range: 'custom', from: '2026-02-31', to: '2026-13-45' }, NOW, TZ);
  assert.deepEqual([r.fromDay, r.toDay], ['2026-12-04', '2026-12-04']);
});

test('a very old start is cut to ten years, days and start match', () => {
  const r = resolveRange({ range: 'custom', from: '0001-01-01', to: '2026-12-04' }, NOW, TZ);
  assert.equal(r.days.length, 3660);
  assert.equal(r.days[0], r.fromDay);
  assert.equal(r.days.at(-1), '2026-12-04');
});

test('a sale exactly at midnight belongs to the new day, whatever the timestamp looks like', () => {
  const r = resolveRange({}, NOW, TZ);
  assert.equal(inRange('2026-12-03T23:00:00+00:00', r), true);
  assert.equal(inRange('2026-12-04T00:00:00+01:00', r), true);
  assert.equal(inRange('2026-12-03T22:59:59.999+00:00', r), false);
});
