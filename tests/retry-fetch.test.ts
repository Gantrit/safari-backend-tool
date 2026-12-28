import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retryTokenRejection } from '../lib/supabase/retry-fetch.ts';

const fake = (responses: Response[]) => {
  let calls = 0;
  const fn = (async () => responses[Math.min(calls++, responses.length - 1)].clone()) as typeof fetch;
  return { fn, calls: () => calls };
};
const rejected = () => new Response('{"code":"PGRST303","message":"JWT issued at future"}', { status: 401 });

test('a rejected fresh token is retried until it is accepted', async () => {
  const f = fake([rejected(), rejected(), new Response('[]', { status: 200 })]);
  assert.equal((await retryTokenRejection(f.fn, [0, 0, 0])('http://x')).status, 200);
  assert.equal(f.calls(), 3);
});

test('a wrong key is not retried and lasting rejections end with the 401', async () => {
  const wrong = fake([new Response('{"message":"Invalid API key"}', { status: 401 })]);
  assert.equal((await retryTokenRejection(wrong.fn, [0, 0])('http://x')).status, 401);
  assert.equal(wrong.calls(), 1);
  const lasting = fake([rejected()]);
  assert.match(await (await retryTokenRejection(lasting.fn, [0, 0])('http://x')).text(), /PGRST303/);
  assert.equal(lasting.calls(), 3);
});
