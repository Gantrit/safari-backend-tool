import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayRangeUtc } from '../lib/time.ts';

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
