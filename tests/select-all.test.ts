import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectAll } from '../lib/select-all.ts';
import { uniqueBy } from '../lib/unique.ts';

/** Tut so, als wäre es ein Supabase-Query mit `total` Zeilen; merkt sich Sortierung, Abschnitte und wie viele gleichzeitig liefen. */
function fakeTable(total: number, failAt?: number) {
  const seen = { orders: [] as string[][], ranges: [] as number[], peak: 0 };
  let running = 0;
  const build = () => {
    const orders: string[] = [];
    const query = {
      order(column: string) { orders.push(column); return query; },
      async range(from: number, to: number) {
        seen.orders.push(orders); seen.ranges.push(from); seen.peak = Math.max(seen.peak, ++running);
        await new Promise(done => setTimeout(done, 1));
        running--;
        if (from === failAt) return { data: null, error: { message: 'canceling statement due to statement timeout' } };
        return { data: Array.from({ length: Math.max(0, Math.min(to + 1, total) - from) }, (_, i) => ({ id: from + i })), error: null };
      },
    };
    return query;
  };
  return { build, seen };
}

test('selectAll loads every row once and in order, also at the edge of a page', async () => {
  for (const total of [0, 1, 999, 1000, 1001, 5000, 7218]) {
    const { build } = fakeTable(total);
    const rows = await selectAll<{ id: number }>(build, ['id']);
    assert.deepEqual(rows.map(r => r.id), Array.from({ length: total }, (_, i) => i), `${total} rows`);
  }
});

test('selectAll asks once for a short table and four pages at a time for a long one', async () => {
  const short = fakeTable(12);
  await selectAll(short.build, ['id']);
  assert.deepEqual(short.seen.ranges, [0]);
  const long = fakeTable(7218);
  await selectAll(long.build, ['id']);
  assert.equal(long.seen.peak, 4);
});

test('selectAll sorts every page by the unique key', async () => {
  const { build, seen } = fakeTable(2500);
  await selectAll(() => build().order('spent'), ['om_account_id', 'fan_id']);
  assert.ok(seen.orders.every(o => o.join() === 'spent,om_account_id,fan_id'));
});

test('selectAll throws instead of returning too few rows', async () => {
  await assert.rejects(selectAll(fakeTable(5000, 3000).build, ['id']), /statement timeout/);
  await assert.rejects(selectAll(fakeTable(Infinity).build, ['id']), /shorter period/);
});

test('uniqueBy keeps the last row per key', () => {
  assert.deepEqual(uniqueBy([{ k: 'a', v: 1 }, { k: 'b', v: 2 }, { k: 'a', v: 3 }], r => r.k), [{ k: 'a', v: 3 }, { k: 'b', v: 2 }]);
});
