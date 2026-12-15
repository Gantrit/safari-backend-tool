import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterLinkPath, checkPassword, normalizeUsername, parseIdentifier } from '../lib/access.ts';

test('usernames are lower-cased and checked', () => {
  assert.equal(normalizeUsername(' JC '), 'jc');
  assert.equal(normalizeUsername('@Sky'), 'sky');
  assert.equal(normalizeUsername('lloyd.m_1'), 'lloyd.m_1');
  assert.equal(normalizeUsername('a'), null);
  assert.equal(normalizeUsername('has space'), null);
  assert.equal(normalizeUsername('x'.repeat(33)), null);
  assert.equal(normalizeUsername(42), null);
});

test('login field accepts email or username', () => {
  assert.deepEqual(parseIdentifier(' Tan@Example.com '), { email: 'tan@example.com' });
  assert.deepEqual(parseIdentifier('JC'), { username: 'jc' });
  assert.deepEqual(parseIdentifier('@sky'), { username: 'sky' });
  assert.equal(parseIdentifier('not an@email'), null);
  assert.equal(parseIdentifier(''), null);
});

test('password rule', () => {
  assert.equal(checkPassword('short'), 'short');
  assert.equal(checkPassword('        '), 'short');
  assert.equal(checkPassword('long-enough'), null);
  assert.equal(checkPassword('ä'.repeat(40)), 'long');
});

test('links from reset and invite emails lead to setting a password', () => {
  assert.equal(afterLinkPath('recovery'), '/account?set=password');
  assert.equal(afterLinkPath('invite'), '/account?set=password');
  assert.equal(afterLinkPath('magiclink'), '/');
  assert.equal(afterLinkPath(null), '/');
});
