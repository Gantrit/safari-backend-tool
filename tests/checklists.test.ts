import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDay, cleanItemInput, progress, type ChecklistItem, type Mark } from '../lib/checklists.ts';

const item = (id: string, over: Partial<ChecklistItem> = {}): ChecklistItem => ({ id, audience: 'manager', sections: ['once'], title: id, title_de: null, per_chatter: false, sort: 10, active: true, ...over });
const mark = (item_id: string, over: Partial<Mark> = {}): Mark => ({ day: '2026-12-24', owner: '', item_id, section: 'once', subject: '', title: `${item_id} old`, done_by: 'a@x.de', done_at: '2026-12-24T10:00:00Z', ...over });

test('a 3x check shows once per part of the shift and is ticked separately', () => {
  const day = buildDay([item('a', { sections: ['start', 'mid', 'end'] })], [mark('a', { section: 'mid' })], [], 'en');
  assert.deepEqual(day.map(s => [s.section, s.done, s.total]), [['start', 0, 1], ['mid', 1, 1], ['end', 0, 1]]);
});

test('per chatter items get one row per chatter', () => {
  const [once] = buildDay([item('stat', { per_chatter: true })], [mark('stat', { subject: '2' })], [{ id: '1', name: 'One' }, { id: '2', name: 'Two' }], 'en');
  assert.deepEqual(once.entries.map(e => [e.subjectName, !!e.done]), [['One', false], ['Two', true]]);
  assert.deepEqual(buildDay([item('stat', { per_chatter: true })], [], [], 'en'), [], 'no chatters, no empty section');
});

test('hidden items stay on days where they were ticked, with the old text', () => {
  const [once] = buildDay([item('a', { active: false })], [mark('a')], [], 'en');
  assert.equal(once.entries[0].title, 'a old');
  assert.deepEqual(buildDay([item('a', { active: false })], [], [], 'en'), []);
});

test('items are sorted and use the German text when there is one', () => {
  const [once] = buildDay([item('b', { sort: 20 }), item('a', { sort: 10, title_de: 'A deutsch' })], [], [], 'de');
  assert.deepEqual(once.entries.map(e => e.title), ['A deutsch', 'b']);
});

test('item form needs a text, a time and a list', () => {
  assert.equal(cleanItemInput({ audience: 'manager', sections: ['once'], title: ' ' }), null);
  assert.equal(cleanItemInput({ audience: 'manager', sections: ['bogus'], title: 'x' }), null);
  assert.equal(cleanItemInput({ audience: 'boss', sections: ['once'], title: 'x' }), null);
  assert.deepEqual(cleanItemInput({ audience: 'chatter', sections: ['end', 'start'], title: ' x ', per_chatter: true, sort: -1 }),
    { audience: 'chatter', sections: ['start', 'end'], title: 'x', title_de: null, per_chatter: false, sort: 100 });
});

test('progress counts ticks', () => assert.deepEqual(progress([{ done: null }, { done: { by: 'a', at: 'b' } }]), { done: 1, total: 2 }));
