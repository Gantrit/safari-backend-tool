import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSpenderRows, needsNotes, notesSummary, spendByFan, topPerCreator, type NotesCheck, type Tx } from '../lib/spenders.ts';
import { parseNotesTemplate } from '../lib/targets.ts';

const tx = (fan: string, amount: number, type: string, at: string, acc = 1): Tx => ({ om_account_id: acc, fan_id: fan, amount, type, occurred_at: at });
const targets = { notes_min_spend: 20, notes_big_spend: 100 };
const fields = parseNotesTemplate('Name\nAge\n+ Job');

test('spend per fan counts PPV and tips, not subscriptions, highest first', () => {
  const s = spendByFan([
    tx('a', 50, 'Payment for message from x', '2026-12-16T10:00:00Z'),
    tx('a', 10, 'Tip from x', '2026-12-16T12:00:00Z'),
    tx('a', 15, 'Subscription from x', '2026-12-16T09:00:00Z'),
    tx('b', 100, 'Tip from y', '2026-12-16T08:00:00Z'),
    { om_account_id: 1, fan_id: null, amount: 30, type: 'Tip from z', occurred_at: '2026-12-16T08:00:00Z' },
  ]);
  assert.deepEqual(s.map(r => [r.fan_id, r.spent, r.sales, r.tips, r.buys]), [['b', 100, 0, 100, 1], ['a', 60, 50, 10, 2]]);
  assert.equal(s[1].lastBuyAt, '2026-12-16T12:00:00Z');
});

test('notes status per spender: required fields by total spent, missing/empty/unchecked', () => {
  const spend = spendByFan([
    tx('big', 150, 'Tip from', '2026-12-16T10:00:00Z'),
    tx('base', 25, 'Tip from', '2026-12-16T10:00:00Z'),
    tx('small', 5, 'Tip from', '2026-12-16T10:00:00Z'),
    tx('new', 30, 'Tip from', '2026-12-16T10:00:00Z'),
    tx('empty', 40, 'Tip from', '2026-12-16T10:00:00Z'),
  ]);
  const check = (fan: string, filled: string[], missing: string[], n = 1): [string, NotesCheck] =>
    [`1:${fan}`, { om_account_id: 1, fan_id: fan, filled, missing, note_count: n, checked_at: '2026-12-16T11:00:00Z' }];
  const checks = new Map([
    check('big', ['Name', 'Age'], ['Job']),
    check('base', ['Name', 'Age'], ['Job']),
    check('small', [], ['Name', 'Age', 'Job']),
    check('empty', [], ['Name', 'Age', 'Job'], 0),
  ]);
  // „small“ hat insgesamt schon $80 ausgegeben: Gesamtausgaben zählen, nicht nur heute.
  const rows = buildSpenderRows(spend, new Map([['1:small', 80]]), checks, fields, targets);
  const by = Object.fromEntries(rows.map(r => [r.fan_id, r]));
  assert.equal(by.big.status, 'missing');
  assert.deepEqual(by.big.missing, ['Job']);
  assert.equal(by.base.status, 'ok');
  assert.equal(by.small.lifetime, 80);
  assert.deepEqual(by.small.missing, ['Name', 'Age']);
  assert.equal(by.new.status, 'unchecked');
  assert.equal(by.empty.status, 'empty');
  assert.deepEqual(rows.filter(needsNotes).map(r => r.fan_id).sort(), ['big', 'empty', 'small']);
  const sum = notesSummary(rows);
  assert.deepEqual({ required: sum.required, checked: sum.checked, ok: sum.ok, open: sum.open, unchecked: sum.unchecked }, { required: 5, checked: 4, ok: 1, open: 3, unchecked: 1 });
});

test('below the minimum nothing is required', () => {
  const rows = buildSpenderRows(spendByFan([tx('x', 5, 'Tip from', '2026-12-16T10:00:00Z')]), new Map(), new Map(), fields, targets);
  assert.equal(rows[0].status, 'not_required');
  assert.equal(notesSummary(rows).pct, null);
});

test('top spender per creator, creators without sales get null', () => {
  const rows = buildSpenderRows(spendByFan([
    tx('a', 50, 'Tip from', '2026-12-16T10:00:00Z', 1), tx('b', 70, 'Tip from', '2026-12-16T10:00:00Z', 1), tx('c', 5, 'Tip from', '2026-12-16T10:00:00Z', 2),
  ]), new Map(), new Map(), fields, targets);
  const top = topPerCreator(rows, [1, 2, 3]);
  assert.deepEqual(top.map(t => [t.id, t.top?.fan_id ?? null, t.count, t.total]), [[1, 'b', 2, 120], [2, 'c', 1, 5], [3, null, 0, 0]]);
});
