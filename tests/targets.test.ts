import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_TARGETS, checkNotes, mergeTargets, parseNotesTemplate, parseTargetForm } from '../lib/targets.ts';

test('defaults use the targets Tan named', () => {
  assert.equal(DEFAULT_TARGETS.welcome_reply_rate_min, 30);
  assert.equal(DEFAULT_TARGETS.mass_view_rate_min, 3);
  assert.equal(DEFAULT_TARGETS.response_time_max_sec, 60);
  assert.equal(DEFAULT_TARGETS.ppv_followup_min, 5);
  assert.equal(DEFAULT_TARGETS.trial_buy_rate_min, 5);
});

test('saved targets override defaults, nonsense falls back', () => {
  const t = mergeTargets({ welcome_reply_rate_min: 25, mass_view_rate_min: 'abc', response_time_max_sec: -5, whale_min_spend: '800' });
  assert.equal(t.welcome_reply_rate_min, 25);
  assert.equal(t.mass_view_rate_min, 3);
  assert.equal(t.response_time_max_sec, 60);
  assert.equal(t.whale_min_spend, 800);
  assert.deepEqual(mergeTargets(null), DEFAULT_TARGETS);
});

test('form parsing accepts comma decimals and reports invalid fields', () => {
  const form = Object.fromEntries(Object.entries(DEFAULT_TARGETS).map(([k, v]) => [k, String(v)]));
  const ok = parseTargetForm({ ...form, mass_purchase_rate_min: '0,8' });
  assert.ok('targets' in ok && ok.targets.mass_purchase_rate_min === 0.8);
  const bad = parseTargetForm({ ...form, welcome_reply_rate_min: '150', fan_wait_alert_min: '' });
  assert.ok('invalid' in bad);
  assert.deepEqual('invalid' in bad && bad.invalid.sort(), ['fan_wait_alert_min', 'welcome_reply_rate_min']);
});

test('notes check finds filled fields by label lines, synonyms and titles', () => {
  const fields = parseNotesTemplate(undefined);
  const r = checkNotes([
    { title: null, note: 'Name: Thomas\nAlter: 34\nHerkunft - Texas\nJob:' },
    { title: 'Likes', note: 'feet, gym pics' },
  ], fields);
  assert.deepEqual(r.filled, ['Name', 'Age', 'From', 'Likes']);
  assert.deepEqual(r.missing, ['Job', 'Relationship']);
  assert.equal(r.complete, false);
  assert.equal(checkNotes([], fields).missing.length, fields.length);
});

test('notes template parses lines with synonyms', () => {
  const f = parseNotesTemplate('Name\n\nPet / Haustier');
  assert.deepEqual(f, [{ name: 'Name', synonyms: ['Name'] }, { name: 'Pet', synonyms: ['Pet', 'Haustier'] }]);
});
