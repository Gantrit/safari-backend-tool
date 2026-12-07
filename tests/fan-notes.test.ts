import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiFieldList, chatTranscript, noteText, normalizeFields, parseFanRef, plainText } from '../lib/fan-notes.ts';
import { checkNotes, parseNotesTemplate } from '../lib/targets.ts';

test('plain text strips OnlyFans HTML', () => {
  assert.equal(plainText('<p>Hey &amp; hi<br/>you</p>'), 'Hey & hi\nyou');
  assert.equal(plainText(null), '');
});

test('transcript is oldest first, marks mass messages and PPV, skips empty', () => {
  const { text, count } = chatTranscript([
    { id: 3, is_sent_by_me: true, created_at: '2026-12-02T10:00:00Z', text: 'Unlock?', price: 15, sender: { type: 'chatter' } },
    { id: 1, is_sent_by_me: true, created_at: '2026-12-01T10:00:00Z', text: 'Hi all', sender: { type: 'mass_message' } },
    { id: 2, is_sent_by_me: false, created_at: '2026-12-01T11:00:00Z', text: 'I am a nurse from Ohio' },
    { id: 4, is_sent_by_me: false, created_at: '2026-12-02T11:00:00Z', text: '' },
  ]);
  assert.equal(count, 3);
  const lines = text.split('\n');
  assert.match(lines[0], /Creator \(mass message\): Hi all/);
  assert.match(lines[1], /^\[2026-12-01 12:00\] Fan: I am a nurse/); // Berlin time
  assert.match(lines[2], /Creator: Unlock\? \[PPV \$15\]/);
});

test('long chats keep the newest messages', () => {
  const msgs = Array.from({ length: 50 }, (_, i) => ({ id: i, is_sent_by_me: false, created_at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(), text: `msg ${i} ${'x'.repeat(50)}` }));
  const { text } = chatTranscript(msgs, 500);
  assert.ok(text.length <= 510);
  assert.match(text, /msg 49/);
  assert.doesNotMatch(text, /msg 0 /);
});

test('field list = note template + extra fields, no duplicates', () => {
  const fields = aiFieldList(parseNotesTemplate(['Name', 'Job / Work', 'Spending']));
  assert.deepEqual(fields.map(f => f.label), ['Name', 'Job', 'Spending', 'Promises & open topics', 'Next topics', 'Avoid']);
});

test('AI fields follow the expected order, unknown becomes empty', () => {
  const out = normalizeFields([{ label: 'Name' }, { label: 'Job' }, { label: 'Avoid' }], [
    { label: 'job', value: 'Nurse' }, { label: 'Name', value: 'unknown' }, { label: 'Extra', value: 'x' },
  ]);
  assert.deepEqual(out, [{ label: 'Name', value: '' }, { label: 'Job', value: 'Nurse' }, { label: 'Avoid', value: '' }]);
});

test('note text shows missing fields as dash and passes the notes check for filled ones', () => {
  const text = noteText('Likes gym pics.', [{ label: 'Name', value: 'Mike' }, { label: 'Job', value: '' }]);
  assert.equal(text, 'Name: Mike\nJob: —\n\nLikes gym pics.');
  const r = checkNotes([{ title: 'AI summary', note: text }], parseNotesTemplate(['Name', 'Job']));
  assert.deepEqual(r.filled, ['Name']);
});

test('fan reference validation', () => {
  assert.deepEqual(parseFanRef('101', '5001'), { account: 101, fan: '5001' });
  assert.equal(parseFanRef(0, '5001'), null);
  assert.equal(parseFanRef(101, '0123'), null);
  assert.equal(parseFanRef(101, 'abc'), null);
});
