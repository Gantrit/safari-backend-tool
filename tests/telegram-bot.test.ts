import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  answeredText, connectCode, doneText, fanEvent, handledFilter, parseCallback, parseCommand, parseKinds, purchaseText,
  validConnectCode, validWebhookSecret, waitingText, webhookSecret,
} from '../lib/telegram-bot.ts';

const now = Date.parse('2026-12-27T12:10:00Z');

test('connect code: valid now and in the next half hour, then expired; other bots’ codes fail', () => {
  const code = connectCode('1:abc', now);
  assert.match(code, /^[0-9A-F]{10}$/);
  assert.ok(validConnectCode('1:abc', ` ${code.toLowerCase()} `, now));
  assert.ok(validConnectCode('1:abc', code, now + 30 * 60_000));
  assert.ok(!validConnectCode('1:abc', code, now + 61 * 60_000));
  assert.ok(!validConnectCode('1:other', code, now));
  assert.ok(!validConnectCode('1:abc', '', now));
});

test('webhook secret: Telegram-safe characters, missing or wrong header is refused', () => {
  assert.match(webhookSecret('1:abc'), /^[A-Za-z0-9_-]{1,256}$/);
  assert.ok(validWebhookSecret('1:abc', webhookSecret('1:abc')));
  assert.ok(!validWebhookSecret('1:abc', null));
  assert.ok(!validWebhookSecret('1:abc', 'x'));
});

test('commands: with bot name, with line breaks, for other bots, plain text', () => {
  assert.deepEqual(parseCommand('/note@SafariBot likes dogs\nlives in Ohio', 'safaribot'), { name: 'note', args: 'likes dogs\nlives in Ohio' });
  assert.deepEqual(parseCommand('/open'), { name: 'open', args: '' });
  assert.equal(parseCommand('/note@OtherBot x', 'SafariBot'), null);
  assert.equal(parseCommand('ok I take him'), null);
  assert.equal(parseCommand(undefined), null);
});

test('texts escape fan names and leave out unknown amounts instead of showing $0', () => {
  const a = { fan: '<Paul> & co', creator: 'Alpha', spent: null };
  assert.equal(waitingText({ ...a, minutes: 6, afterPpv: false }), '⏰ <b>&lt;Paul&gt; &amp; co</b> · Alpha\nWaiting for a reply for 6 min');
  assert.match(waitingText({ ...a, spent: 120.5, minutes: 6, afterPpv: true, price: 25 }), /PPV \(\$25\), waiting for 6 min\nSpent so far: \$120\.50$/);
  assert.match(purchaseText({ ...a, amount: 9.99, tip: true }), /\nTip: \$9\.99$/);
  assert.match(purchaseText({ ...a, amount: null, tip: false }), /\nPPV bought$/);
  assert.match(doneText('x', 'A <b>'), /Done by A &lt;b&gt;$/);
  assert.match(answeredText('x'), /Answered in OnlyMonsters$/);
});

test('OnlyMonsters events: stable keys so a retry is not sent twice', () => {
  const at = '2026-06-15T10:00:00.000Z';
  const ppv = { fan_id: '7', content_type: 'message', content_id: '55', purchase_id: null, price_gross: 9.99, purchased_at: at };
  assert.deepEqual(fanEvent('fans.ppv.purchased', ppv, 101, 'now'), { kind: 'purchase', fanId: '7', at, amount: 9.99, tip: false, dedupe: 'ppv:101:message:55:7' });
  assert.equal(fanEvent('fans.ppv.purchased', { ...ppv, purchase_id: 'p1' }, 101, 'now')?.dedupe, 'ppv:p1');
  assert.equal(fanEvent('fans.tip.received', { fan_id: 7, tip_id: '9', amount_gross: 5, tipped_at: at }, 101, 'now')?.dedupe, 'tip:9');
  assert.equal(fanEvent('fans.subscription.new_subscriber', { fan_id: '7' }, 101, 'now')?.dedupe, 'sub:101:7');
  assert.equal(fanEvent('chat.message', { fan_id: '7' }, 101, 'now'), null);
  assert.equal(fanEvent('fans.tip.received', {}, 101, 'now'), null);
});

test('done covers exactly one fan message, in any timestamp format', () => {
  const handled = handledFilter([{ om_account_id: 1, fan_id: '7', since: '2026-12-27T12:00:00+00:00' }]);
  assert.ok(handled({ om_account_id: 1, fan_id: '7', since: '2026-12-27T12:00:00.000Z' }));
  assert.ok(!handled({ om_account_id: 1, fan_id: '7', since: '2026-12-27T12:05:00.000Z' }));
  assert.ok(!handled({ om_account_id: 2, fan_id: '7', since: '2026-12-27T12:00:00.000Z' }));
});

test('buttons and alert types from outside are checked', () => {
  const id = '0b8f1c1e-1111-4222-8333-444455556666';
  assert.deepEqual(parseCallback(`done:${id}`), { action: 'done', id });
  assert.equal(parseCallback('done:1;drop'), null);
  assert.equal(parseCallback(undefined), null);
  assert.deepEqual(parseKinds(['new_sub', 'nope', 'waiting']), ['waiting', 'new_sub']);
});
