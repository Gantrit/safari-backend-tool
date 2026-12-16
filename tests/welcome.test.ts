import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeWelcomeStatus, chatUrl, type OmMessage } from '../lib/welcome.ts';

const sub = '2026-12-03T20:52:00.000Z';
const me = (at: string, isNew: boolean, type: string | null = 'am', user: string | null = null): OmMessage =>
  ({ id: at, is_sent_by_me: true, is_new: isNew, created_at: at, sender: { type, user_id: user } });
const fan = (at: string): OmMessage => ({ id: at, is_sent_by_me: false, is_new: false, created_at: at, sender: { type: null, user_id: null } });

test('unseen when the welcome message still has one tick', () => {
  const r = computeWelcomeStatus(sub, [me('2026-12-03T20:53:00Z', true)]);
  assert.equal(r.status, 'unseen');
  assert.equal(r.welcomeIsAuto, true);
});

test('seen when the fan read but did not answer', () => {
  const r = computeWelcomeStatus(sub, [me('2026-12-03T20:53:00Z', false)]);
  assert.equal(r.status, 'seen');
});

test('replied wins over seen and records the chatter', () => {
  const r = computeWelcomeStatus(sub, [
    me('2026-12-03T20:53:00Z', false),
    fan('2026-12-03T20:55:00Z'),
    me('2026-12-03T20:57:00Z', true, 'chatter', '228022'),
  ]);
  assert.equal(r.status, 'replied');
  assert.equal(r.firstFanReplyAt, '2026-12-03T20:55:00Z');
  assert.equal(r.lastChatterId, 228022);
});

test('messages from before the subscription are ignored', () => {
  const r = computeWelcomeStatus(sub, [fan('2026-07-01T10:00:00Z'), me('2026-07-01T10:01:00Z', false)]);
  assert.equal(r.status, 'no_message');
});

test('chat link points to the OnlyFans chat', () => {
  assert.equal(chatUrl('onlyfans', '608148856'), 'https://onlyfans.com/my/chats/chat/608148856');
  assert.equal(chatUrl('fansly', '1'), null);
});

test('OnlyMonsters chat link template fills placeholders', async () => {
  const { omChatUrl } = await import('../lib/welcome.ts');
  const v = { fanId: '123', omAccountId: 7, platformAccountId: '999', username: 'bob' };
  assert.equal(omChatUrl(undefined, v), null);
  assert.equal(omChatUrl('https://om.example/chat/{om_account_id}/{fan_id}?u={username}', v), 'https://om.example/chat/7/123?u=bob');
  assert.equal(omChatUrl('x/{username}', { ...v, username: null }), null);
});

test('follow-ups after the welcome message and chat state for alerts', async () => {
  const { computeChatState } = await import('../lib/welcome.ts');
  const msgs: OmMessage[] = [
    me('2026-12-03T20:53:00Z', false),
    { ...me('2026-12-03T21:10:00Z', false, 'chatter', '7'), price: 25 },
    fan('2026-12-03T21:15:00Z'),
  ];
  const r = computeWelcomeStatus(sub, msgs);
  assert.equal(r.followups, 1);
  assert.equal(r.lastFanMsgAt, '2026-12-03T21:15:00Z');
  const c = computeChatState(msgs);
  assert.equal(c.fanWroteLast, true);
  assert.equal(c.lastPpvSentAt, '2026-12-03T21:10:00Z');
  assert.equal(c.lastPpvPrice, 25);
  // Zuständiger Chatter = letzte Chatter-Nachricht (Top Spenders, Alerts → Notes).
  assert.equal(c.lastChatterId, 7);
  assert.equal(c.lastChatterAt, '2026-12-03T21:10:00Z');
  assert.equal(computeChatState([fan('2026-12-03T21:15:00Z')]).lastChatterId, null);
  assert.equal(computeChatState(msgs.slice(0, 2)).fanWroteLast, false);
  assert.equal(computeWelcomeStatus(sub, []).followups, null);
});
