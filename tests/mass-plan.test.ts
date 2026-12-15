import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanSlotInput, matchSent, mondayOf, nextWeekStatus, normalizeText, parseDayCell, parseKind, parseSheetPaste, parseTime, planDueDay,
  similarity, weekDays, weekTotals, type SentMass, type Slot,
} from '../lib/mass-plan.ts';

const MON = '2026-12-14';

test('monday of a week and the 7 days', () => {
  assert.equal(mondayOf('2026-12-20'), MON); // Sonntag
  assert.equal(mondayOf(MON), MON);
  assert.deepEqual(weekDays(MON), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
});

test('plan is due on the Sunday before, Nina on the Thursday before', () => {
  assert.equal(planDueDay('2026-12-21', 0), '2026-12-20');
  assert.equal(planDueDay('2026-12-21', 4), '2026-12-17');
});

test('text comparison ignores emojis, case and punctuation', () => {
  assert.equal(normalizeText('HEYY!! 🙈'), 'heyy');
  assert.equal(similarity('HEYY!! 🙈', 'heyy'), 1);
  assert.equal(similarity('miss me?', 'hey babe, miss me? 😘'), 0.9);
  assert.ok(similarity('new set just dropped', 'something else entirely') < 0.5);
  assert.equal(similarity('', 'x'), 0);
});

const slot = (p: Partial<Slot>): Slot => ({ creator_slug: 'nina', day: MON, slot: 1, kind: 'picture', text: '', instruction: '', duration: null, time_of_day: null, price: null, status: 'planned', om_account_id: null, om_mass_id: null, ...p });
const mass = (p: Partial<SentMass>): SentMass => ({ om_account_id: 1, kind: 'mass', id: 'm1', text: null, created_at: `${MON}T10:00:00Z`, price_gross: 0, sent: 1000, viewed: 30, replied: null, purchased: 2, purchased_gross: 30, ...p });
const dayOf = (iso: string) => iso.slice(0, 10);

test('planned MMs match sent ones by creator, day and text; each sent MM only once', () => {
  const slots = [slot({ slot: 1, text: 'Good morning babe ☀️' }), slot({ slot: 2, text: 'Good morning babe' }), slot({ slot: 3, text: 'bath pics', day: '2026-12-15' })];
  const sent = [mass({ id: 'a', text: 'good morning babe ☀️' }), mass({ id: 'b', text: 'bath pics', created_at: `${MON}T20:00:00Z` }), mass({ id: 'c', om_account_id: 2, text: 'Good morning babe' })];
  const m = matchSent(slots, sent, s => (s === 'nina' ? [1] : []), dayOf);
  assert.equal(m.get(`nina|${MON}|1`)?.mass.id, 'a');
  assert.equal(m.has(`nina|${MON}|2`), false, 'a is used, c belongs to another account');
  assert.equal(m.has('nina|2026-12-15|3'), false, 'b was sent on another day');
});

test('a manual link wins over the automatic match', () => {
  const slots = [slot({ slot: 1, text: 'hey', om_account_id: 1, om_mass_id: 'b' }), slot({ slot: 2, text: 'hey' })];
  const sent = [mass({ id: 'a', text: 'hey' }), mass({ id: 'b', text: 'other' })];
  const m = matchSent(slots, sent, () => [1], dayOf);
  assert.deepEqual([m.get(`nina|${MON}|1`)?.mass.id, m.get(`nina|${MON}|1`)?.auto], ['b', false]);
  assert.equal(m.get(`nina|${MON}|2`)?.mass.id, 'a');
});

test('week totals: planned of 21, sent, views and revenue from matched messages', () => {
  const slots = [slot({ slot: 1, text: 'a' }), slot({ slot: 2, kind: 'eyecatcher' }), slot({ slot: 3, text: 'c', status: 'skipped' }), slot({ slot: 1, day: '2026-12-15', text: 'x', status: 'ready' })];
  const m = matchSent(slots, [mass({ id: 'a', text: 'a', viewed: 50, sent: 1000 }), mass({ id: 'n', text: 'zzz', viewed: null, sent: 500 })], () => [1], dayOf);
  const t = weekTotals(slots, m);
  assert.equal(t.target, 21);
  assert.equal(t.planned, 3);
  assert.equal(t.ready, 1);
  assert.equal(t.sent, 1);
  assert.deepEqual([t.delivered, t.viewed, t.viewBase, t.bought, t.revenue], [1000, 50, 1000, 2, 30]);
});

test('type, time of day and day cells from the sheet', () => {
  assert.equal(parseKind('Video + Text'), 'video');
  assert.equal(parseKind('Bild + Text'), 'picture');
  assert.equal(parseKind('Audio'), 'audio');
  assert.equal(parseKind('nur Emoji'), 'eyecatcher');
  assert.equal(parseTime('POV im Bett, ABENDS'), 'evening');
  assert.equal(parseTime('morgens im Bad'), 'morning');
  assert.equal(parseTime('egal'), null);
  assert.equal(parseDayCell('Montag', MON), MON);
  assert.equal(parseDayCell('Sun', MON), '2026-12-20');
  assert.equal(parseDayCell('16.12.', MON), '2026-12-16');
  assert.equal(parseDayCell('Mi 16.12.2026', MON), '2026-12-16');
  assert.equal(parseDayCell('2026-12-17', MON), '2026-12-17');
  assert.equal(parseDayCell('', MON), null);
});

test('paste from Google Sheets with header: empty day cells repeat the day above, numbers count up', () => {
  const paste = [
    'Tag\t#\tTyp\tText\tInstruction',
    'Montag\t1\tAudio\tGuten Morgen ihr Lieben\tAudio-Gruß zum Wochenstart, 5-10 Sek',
    '\t2\tBild + Text\tHEYY!! 🙈\tLingerie im Bad, hell',
    '\t\tVideo + Text\tna, schon im Bett?\tPOV im Bett, Lingerie, ABENDS, 5-10 Sek',
    'Dienstag\t1\tEyecatcher\t🙈\t',
    '\t\t\t\t',
  ].join('\n');
  const r = parseSheetPaste(paste, MON);
  assert.equal(r.rows.length, 4);
  assert.deepEqual(r.rows.map(x => `${x.day}|${x.slot}|${x.kind}`), [`${MON}|1|audio`, `${MON}|2|picture`, `${MON}|3|video`, '2026-12-15|1|eyecatcher']);
  assert.equal(r.rows[0].duration, '5-10 Sek');
  assert.equal(r.rows[2].time_of_day, 'evening');
  assert.equal(r.skipped, 0, 'blank rows are ignored');
});

test('paste without header uses Day, #, Type, Text, Instruction; other weeks are skipped; CSV with quotes', () => {
  const r = parseSheetPaste('Mo;1;Bild;"Hi, babe";Selfie\n23.12.;1;Audio;x;y', MON);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].text, 'Hi, babe');
  assert.equal(r.skipped, 1);
  assert.deepEqual(parseSheetPaste('', MON).rows, []);
});

test('slot input is cleaned and checked', () => {
  assert.equal(cleanSlotInput({ day: 'x', slot: 1 }), null);
  assert.equal(cleanSlotInput({ day: MON, slot: 9 }), null);
  const v = cleanSlotInput({ day: MON, slot: '2', kind: 'nope', text: '  hi  ', price: '', time_of_day: 'evening', status: 'sent' })!;
  assert.deepEqual([v.kind, v.text, v.price, v.time_of_day, v.status], ['picture', 'hi', null, 'evening', 'sent']);
  assert.equal(cleanSlotInput({ day: MON, slot: 1, price: -3 })!.price, null);
});

test('only an admin approves or requests changes; everyone can submit', () => {
  assert.equal(nextWeekStatus('draft', 'submit', false), 'submitted');
  assert.equal(nextWeekStatus('submitted', 'approve', false), null);
  assert.equal(nextWeekStatus('submitted', 'approve', true), 'approved');
  assert.equal(nextWeekStatus('submitted', 'changes', true), 'changes');
  assert.equal(nextWeekStatus('changes', 'submit', false), 'submitted');
  assert.equal(nextWeekStatus('submitted', 'reopen', false), 'draft');
  assert.equal(nextWeekStatus('approved', 'reopen', false), null);
  assert.equal(nextWeekStatus('approved', 'submit', true), null);
});
