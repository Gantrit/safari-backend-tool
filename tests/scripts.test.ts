import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanEntryInput, cleanScriptInput, fillName, findWords, ladder, matchesQuery, parsePrice, variants } from '../lib/scripts.ts';

const step = (over: Record<string, unknown> = {}) => ({ kind: 'text', message: 'Hi', media: '', duration: '', price: '', ...over });
const script = (over: Record<string, unknown> = {}) => ({ title: 'Test', category: 'sales', language: 'en', creator_slug: '', setting: '', steps: [step()], sort: 10, ...over });

test('prices: comma, empty and out of range', () => {
  assert.equal(parsePrice('12,50'), 12.5);
  assert.equal(parsePrice(''), null);
  for (const bad of ['abc', '0', '-5', '1001']) assert.equal(parsePrice(bad), undefined, bad);
});

test('a script drops empty steps and keeps the order', () => {
  const r = cleanScriptInput(script({ steps: [step(), step({ message: ' ' }), step({ kind: 'ppv', message: '', media: 'Video 1', price: '15' })] }));
  assert.ok('value' in r);
  assert.deepEqual(r.value.steps.map(s => [s.kind, s.price]), [['text', null], ['ppv', 15]]);
  assert.equal(r.value.creator_slug, null);
});

test('every PPV needs a price, other steps never have one', () => {
  assert.deepEqual(cleanScriptInput(script({ steps: [step({ kind: 'ppv' })] })), { error: 'price' });
  const r = cleanScriptInput(script({ steps: [step({ kind: 'free', price: '20' })] }));
  assert.ok('value' in r && r.value.steps[0].price === null);
});

test('broken scripts are refused', () => {
  assert.deepEqual(cleanScriptInput(script({ title: ' ' })), { error: 'title' });
  assert.deepEqual(cleanScriptInput(script({ steps: [] })), { error: 'steps' });
  assert.deepEqual(cleanScriptInput(script({ steps: Array(41).fill(step()) })), { error: 'steps' });
  for (const over of [{ category: 'x' }, { language: 'fr' }, { creator_slug: 'a b' }, { creator_slug: 5 }, { steps: [null] }, { steps: [step({ kind: 'x' })] }]) {
    assert.deepEqual(cleanScriptInput(script(over)), { error: 'invalid' });
  }
});

test('ladder counts only PPVs', () => {
  const s = { message: '', media: '', duration: '' };
  assert.deepEqual(ladder([{ ...s, kind: 'free', price: null }, { ...s, kind: 'ppv', price: 10.1 }, { ...s, kind: 'ppv', price: 20.2 }]), { count: 2, prices: [10.1, 20.2], total: 30.3 });
});

test('the placeholder never reaches the fan', () => {
  assert.equal(fillName('Hey {name}, how are you?', 'Tom'), 'Hey Tom, how are you?');
  assert.equal(fillName('Hey {name}, how are you?', ' '), 'Hey, how are you?');
  assert.equal(fillName('{name}, are you there?', ''), 'are you there?');
  assert.equal(fillName('Good night, {NAME}!', ''), 'Good night!');
  assert.equal(fillName('Hi {name}', '$&'), 'Hi $&');
});

test('replies split into versions at empty lines', () => {
  assert.deepEqual(variants('One\nstill one\n\n\nTwo\n \n'), ['One\nstill one', 'Two']);
});

test('word check finds whole words and phrases only', () => {
  const words = ['bar', 'red flag', 'Café'].map(title => ({ title }));
  assert.deepEqual(findWords('A RED-flag at the cafe, near the barn', words).map(w => w.title), ['red flag', 'Café']);
  assert.deepEqual(findWords('', words), []);
  assert.deepEqual(findWords('a !!! b', [{ title: '!!!' }]), []);
});

test('entries: replies and chapters need a text, words do not', () => {
  assert.equal(cleanEntryInput({ kind: 'reply', title: 'A', body: '', language: 'en' }), null);
  assert.equal(cleanEntryInput({ kind: 'word', title: '!!', body: '', language: 'en' }), null);
  assert.deepEqual(cleanEntryInput({ kind: 'word', title: ' A ', body: '', language: 'en', sort: 'x' }), { kind: 'word', title: 'A', body: '', language: 'en', sort: 100 });
});

test('search needs every word, in any order', () => {
  assert.ok(matchesQuery('shower even', ['Evening', 'Shower script']));
  assert.ok(!matchesQuery('shower beach', ['Shower script']));
  assert.ok(matchesQuery('', ['x']));
});
