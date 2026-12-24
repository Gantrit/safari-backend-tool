import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanReportInput, groupTotals, parseNumber, suggestNet, suggestShift, totals, type ShiftReport } from '../lib/shift-reports.ts';

const today = '2026-12-24';
const base = { day: today, shift: '2', creator_slug: 'alpha', gross: '100' };

test('numbers: empty stays empty, German and English notation work', () => {
  assert.equal(parseNumber('', false), null);
  assert.equal(parseNumber(null, true), null);
  assert.equal(parseNumber('0', true), 0);
  assert.equal(parseNumber('1.234,50', false), 1234.5);
  assert.equal(parseNumber('1,234.50', false), 1234.5);
  assert.equal(parseNumber('$1,234', false), 1234);
  assert.equal(parseNumber('12,5', false), 12.5);
  assert.equal(parseNumber('12,5', true), undefined);
  assert.equal(parseNumber('-3', false), undefined);
  assert.equal(parseNumber('many', true), undefined);
});

test('report form: valid input, empty fields stay null', () => {
  const r = cleanReportInput({ ...base, ppvs_sent: '10', needs: '  more videos ' }, today);
  assert.ok(r.ok);
  assert.equal(r.value.shift, 2);
  assert.equal(r.value.net, null);
  assert.equal(r.value.mm_replies, null);
  assert.equal(r.value.needs, 'more videos');
});

test('report form names the wrong field', () => {
  const err = (v: Record<string, unknown>) => { const r = cleanReportInput({ ...base, ...v }, today); return r.ok ? null : r.error; };
  assert.equal(err({ day: '2026-12-25' }), 'day');
  assert.equal(err({ shift: 4 }), 'shift');
  assert.equal(err({ creator_slug: '' }), 'creator_slug');
  assert.equal(err({ gross: '' }), 'gross');
  assert.equal(err({ net: '120' }), 'net');
  assert.equal(err({ ppvs_sent: 2, ppvs_unlocked: 3 }), 'ppvs_unlocked');
  assert.equal(err({ mm_replies: 'x' }), 'mm_replies');
});

const report = (over: Partial<ShiftReport>): ShiftReport => ({ id: 'r', day: today, shift: 1, creator_slug: 'alpha', gross: 100, net: 80, mm_replies: null, chat_engagements: null, ppvs_sent: null, ppvs_unlocked: null, needs: '', buyers: '', notes: '', created_by: 'a@x.de', created_at: '', updated_at: '', ...over });

test('totals: missing numbers stay missing, unlock rate only from reports with both numbers', () => {
  const t = totals([report({ ppvs_sent: 10, ppvs_unlocked: 4 }), report({ ppvs_sent: 90 })]);
  assert.equal(t.gross, 200);
  assert.equal(t.mm_replies, null);
  assert.equal(t.ppvs_sent, 100);
  assert.equal(t.rate, 0.4);
  assert.equal(totals([]).gross, null);
});

test('groups: models by revenue, shifts in order', () => {
  const rows = [report({ shift: 3 }), report({ shift: 1, creator_slug: 'bravo', gross: 500 })];
  assert.deepEqual(groupTotals(rows, 'creator_slug').map(g => g.key), ['bravo', 'alpha']);
  assert.deepEqual(groupTotals(rows, 'shift').map(g => g.key), ['1', '3']);
});

test('net suggestion is 80 percent', () => assert.equal(suggestNet(99.99), 79.99));

test('suggested shift: running shift, first hour still offers the previous one', () => {
  const at = (iso: string) => suggestShift(Date.parse(iso), 'Europe/Berlin');
  assert.deepEqual(at('2026-12-24T09:30:00Z'), { day: '2026-12-24', shift: 2 }); // 10:30
  assert.deepEqual(at('2026-12-24T15:10:00Z'), { day: '2026-12-24', shift: 2 }); // 16:10
  assert.deepEqual(at('2026-12-24T16:00:00Z'), { day: '2026-12-24', shift: 3 }); // 17:00
  assert.deepEqual(at('2026-12-24T23:20:00Z'), { day: '2026-12-24', shift: 3 }); // 0:20 am 25.
  assert.deepEqual(at('2026-07-01T23:30:00Z'), { day: '2026-07-02', shift: 1 }); // Sommerzeit, 1:30
});
