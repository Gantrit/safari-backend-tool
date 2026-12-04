import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakdown, classifySub, isNewSub, type ReplyStatus, type SubGroup } from '../lib/subs.ts';

test('paid when the fan paid anything, also with a discount promo', () => {
  assert.equal(classifySub({ price_gross: 7.99, type: 'regular', action: 'subscribe' }), 'paid');
  assert.equal(classifySub({ price_gross: '4.5', type: 'promo', action: 'subscribe' }), 'paid');
});

test('trial when a promo made the sub free', () => {
  assert.equal(classifySub({ price_gross: 0, type: 'promo', action: 'subscribe' }), 'trial');
  assert.equal(classifySub({ price_gross: 0, type: 'promo', action: 'return' }), 'trial');
  assert.equal(classifySub({ price_gross: 0, type: 'personal_trial', action: 'subscribe' }), 'trial');
});

test('free when the account itself is free', () => {
  assert.equal(classifySub({ price_gross: 0, type: 'regular', action: 'subscribe' }), 'free');
  assert.equal(classifySub({ price_gross: null, type: null, action: 'subscribe' }), 'free');
});

test('renewals are not new subs', () => {
  assert.equal(isNewSub({ action: 'prolong' }), false);
  assert.equal(isNewSub({ action: 'return' }), true);
  assert.equal(isNewSub({ action: 'subscribe' }), true);
});

test('breakdown splits first-time and returning subs and adds up', () => {
  // Beispiel wie bei Alanna am 04.12.: 8 Erst-Abos, 15 Rückkehrer
  const rows: [SubGroup, ReplyStatus][] = [
    ...Array<[SubGroup, ReplyStatus]>(4).fill(['first', 'replied']), ['first', 'seen'], ['first', 'seen'], ['first', 'unseen'], ['first', 'no_message'],
    ...Array<[SubGroup, ReplyStatus]>(5).fill(['returning', 'replied']), ...Array<[SubGroup, ReplyStatus]>(7).fill(['returning', 'seen']),
    ...Array<[SubGroup, ReplyStatus]>(3).fill(['returning', 'pending']),
  ];
  const b = breakdown(rows, r => r[0], r => r[1]);
  assert.equal(b.all.total, 23);
  assert.deepEqual([b.first.total, b.first.checked, b.first.replied, b.first.notReplied], [8, 8, 4, 4]);
  assert.deepEqual([b.returning.total, b.returning.checked, b.returning.replied, b.returning.notReplied, b.returning.pending], [15, 12, 5, 7, 3]);
  assert.equal(b.all.replied + b.all.notReplied + b.all.pending, b.all.total);
});
