import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_TARGETS, checkNotes, mergeTargets, noteToText, notesTier, parseNotesTemplate, parseTargetForm, requiredFields, templateLines } from '../lib/targets.ts';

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
    { title: null, note: 'Name: Thomas\nAlter: 34\nHerkunft - Texas\nJob:\nRelationship: married' },
    { title: 'Likes', note: 'feet, gym pics' },
  ], fields);
  assert.deepEqual(r.filled, ['Name', 'Age', 'Location', 'Likes', 'Relationship']);
  assert.deepEqual(r.missing, ['Preferences', 'Job']);
  assert.equal(r.complete, false);
  assert.equal(checkNotes([], fields).missing.length, fields.length);
});

test('empty field does not take the next line as its value', () => {
  const fields = parseNotesTemplate('Job\nName');
  assert.deepEqual(checkNotes([{ title: null, note: 'Job:\nName: Mike' }], fields).missing, ['Job']);
  assert.deepEqual(checkNotes([{ title: null, note: 'Job: —\nName: Mike' }], fields).missing, ['Job']);
});

test('OnlyMonsters HTML notes are read line by line', () => {
  const fields = parseNotesTemplate('Name\nAge / Alter\nLocation / Wohnort');
  const html = '<p>Name: Mike</p><ul><li><p>Alter: 41</p></li></ul><p>Wohnort:</p>';
  const r = checkNotes([{ title: 'Basics', note: html }], fields);
  assert.deepEqual(r.filled, ['Name', 'Age']);
  assert.deepEqual(r.missing, ['Location']);
  assert.equal(noteToText('<p>a &amp; b</p><p>c</p>'), 'a & b\nc');
});

test('notes template parses lines with synonyms and big-spender marks', () => {
  const f = parseNotesTemplate('Name\n\nPet / Haustier\n+ Job / Beruf');
  assert.deepEqual(f, [{ name: 'Name', synonyms: ['Name'] }, { name: 'Pet', synonyms: ['Pet', 'Haustier'] }, { name: 'Job', synonyms: ['Job', 'Beruf'], big: true }]);
  assert.deepEqual(templateLines(f), ['Name', 'Pet / Haustier', '+ Job / Beruf']);
});

test('required note fields depend on total spent ($20 base, $100 all)', () => {
  const f = parseNotesTemplate('Name\n+ Job');
  const t = { notes_min_spend: 20, notes_big_spend: 100 };
  assert.equal(notesTier(10, t), 'none');
  assert.equal(notesTier(20, t), 'base');
  assert.equal(notesTier(150, t), 'big');
  assert.deepEqual(requiredFields(f, 'none'), []);
  assert.deepEqual(requiredFields(f, 'base'), ['Name']);
  assert.deepEqual(requiredFields(f, 'big'), ['Name', 'Job']);
  assert.equal(notesTier(0, { notes_min_spend: 0, notes_big_spend: 100 }), 'none');
});
