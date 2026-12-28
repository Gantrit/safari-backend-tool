import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKeyIn, dayRangeUtc, hourIn, isDay } from '../lib/time.ts';

test('Berlin winter day starts at 23:00 UTC the day before', () => {
  assert.deepEqual(dayRangeUtc('2026-12-03', 'Europe/Berlin'), { from: '2026-12-02T23:00:00.000Z', to: '2026-12-03T22:59:59.999Z' });
});

test('Berlin summer day starts at 22:00 UTC', () => {
  assert.equal(dayRangeUtc('2026-07-16', 'Europe/Berlin').from, '2026-07-15T22:00:00.000Z');
});

test('DST switch day is 23 hours long', () => {
  const r = dayRangeUtc('2026-03-29', 'Europe/Berlin');
  assert.equal(r.from, '2026-03-28T23:00:00.000Z');
  assert.equal(r.to, '2026-03-29T21:59:59.999Z');
});

test('day and hour in Berlin, around midnight and the DST switches', () => {
  const at = (iso: string) => [dayKeyIn(iso, 'Europe/Berlin'), hourIn(iso, 'Europe/Berlin')];
  assert.deepEqual(at('2026-12-27T22:59:59Z'), ['2026-12-27', 23]);
  assert.deepEqual(at('2026-12-27T23:00:00Z'), ['2026-12-28', 0]);
  assert.deepEqual(at('2026-03-29T00:59:59Z'), ['2026-03-29', 1]);
  assert.deepEqual(at('2026-03-29T01:00:00Z'), ['2026-03-29', 3]);
  assert.deepEqual([at('2026-10-25T00:30:00Z')[1], at('2026-10-25T01:30:00Z')[1]], [2, 2]);
});

test('isDay accepts real calendar days only', () => {
  for (const good of ['2026-12-28', '2028-02-29']) assert.equal(isDay(good), true, good);
  for (const bad of ['2026-02-31', '2026-02-29', '2026-13-45', '28.12.2026', '', undefined, 5]) assert.equal(isDay(bad), false, String(bad));
});
