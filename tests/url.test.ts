import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountParam, hrefWith } from '../lib/url.ts';

test('creator filter: only a positive whole number counts', () => {
  assert.equal(accountParam('101'), 101);
  for (const bad of [undefined, '', 'abc', '0', '-5', '1.5', '1e99', 'NaN']) assert.equal(accountParam(bad), null, String(bad));
});

test('hrefWith merges parameters and drops empty ones', () => {
  assert.equal(hrefWith('/subs', { range: '7d', creator: '101' }, { creator: undefined, status: 'open' }), '/subs?range=7d&status=open');
  assert.equal(hrefWith('/subs', {}, {}), '/subs');
});
