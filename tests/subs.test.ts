import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifySub, isNewSub } from '../lib/subs.ts';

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
