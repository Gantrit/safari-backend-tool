import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedPages, canSee, checkChange, homeFor, normalizeEmail, normalizePages, type Member } from '../lib/access.ts';

test('chatter sees backend pages, alerts, notes and fans by default, not traffic, insights or revenue', () => {
  assert.deepEqual(allowedPages({ role: 'chatter', pages: null }), ['alerts', 'checklists', 'shiftreports', 'scripts', 'spenders', 'notes', 'creators', 'massplan', 'overview', 'subs', 'welcome', 'fans', 'chatter']);
  assert.equal(canSee({ role: 'chatter', pages: null }, 'insights'), false);
  assert.equal(canSee({ role: 'chatter', pages: null }, 'revenue'), false);
  assert.equal(canSee({ role: 'chatter', pages: null }, 'traffic'), false);
});

test('traffic can be unlocked per chatter', () => {
  assert.equal(canSee({ role: 'chatter', pages: ['subs', 'traffic'] }, 'traffic'), true);
  assert.equal(canSee({ role: 'chatter', pages: ['subs', 'traffic'] }, 'overview'), false);
  assert.equal(homeFor({ role: 'chatter', pages: ['subs', 'traffic'] }), '/subs');
  assert.equal(homeFor({ role: 'chatter', pages: [] }), null);
});

test('admin always sees everything', () => {
  assert.equal(canSee({ role: 'admin', pages: [] }, 'traffic'), true);
});

test('pages equal to the role default are stored as null', () => {
  assert.equal(normalizePages('chatter', ['chatter', 'subs', 'welcome', 'overview', 'fans', 'alerts', 'spenders', 'notes', 'creators', 'massplan', 'checklists', 'shiftreports', 'scripts']), null);
  assert.deepEqual(normalizePages('chatter', ['traffic', 'bogus', 'subs']), ['subs', 'traffic']);
  assert.equal(normalizePages('admin', ['subs']), null);
});

test('emails are trimmed, lowercased and validated', () => {
  assert.equal(normalizeEmail('  JC@Example.com '), 'jc@example.com');
  assert.equal(normalizeEmail('nope'), null);
  assert.equal(normalizeEmail(42), null);
});

const team: Member[] = [
  { email: 'tan@x.de', name: 'Tan', role: 'admin', active: true, pages: null },
  { email: 'jc@x.de', name: 'JC', role: 'chatter', active: true, pages: null },
];

test('nobody locks themselves out', () => {
  assert.equal(checkChange('tan@x.de', team, 'tan@x.de', { remove: true }), 'self');
  assert.equal(checkChange('tan@x.de', team, 'tan@x.de', { active: false }), 'self');
  assert.equal(checkChange('tan@x.de', team, 'tan@x.de', { role: 'chatter' }), 'self');
});

test('the last active admin stays', () => {
  const two = [...team, { email: 'b@x.de', name: null, role: 'admin' as const, active: true, pages: null }];
  assert.equal(checkChange('b@x.de', team.concat(), 'jc@x.de', { remove: true }), null);
  assert.equal(checkChange('b@x.de', two, 'tan@x.de', { active: false }), null);
  assert.equal(checkChange('jc@x.de', team, 'tan@x.de', { role: 'chatter' }), 'last_admin');
});

test('chatter changes are allowed', () => {
  assert.equal(checkChange('tan@x.de', team, 'jc@x.de', { active: false }), null);
  assert.equal(checkChange('tan@x.de', team, 'jc@x.de', { role: 'admin' }), null);
  assert.equal(checkChange('tan@x.de', team, 'nobody@x.de', { remove: true }), 'not_found');
});
