import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtMoney, fmtNum, fmtStamp } from '../lib/i18n.ts';

test('timestamps are always Berlin time, whatever zone the server runs in', () => {
  assert.equal(fmtStamp('en', '2026-12-28T23:30:00Z', 'time'), '00:30');
  assert.match(fmtStamp('en', '2026-12-28T23:30:00Z', 'short'), /^Dec 29.*00:30$/);
  assert.equal(fmtStamp('de', '2026-07-01T10:00:00+00:00', 'time'), '12:00');
});

test('missing numbers are a dash, zero stays zero', () => {
  assert.deepEqual([fmtNum('en', null), fmtMoney('de', undefined), fmtNum('en', 0), fmtMoney('en', 1250.6)], ['—', '—', '0', '$1,251']);
});
