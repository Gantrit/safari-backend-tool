import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followerHistory, preferredLinkRows, trackerSubCategory } from '../lib/traffic.ts';

const day = (iso: string) => iso.slice(0, 10);

test('GAML wins over other click sources on the same day', () => {
  const rows = preferredLinkRows([
    { account_id: 'a', occurred_at: '2026-12-01T10:00:00Z', source: 'gaml', page_views: 100, clicks: 40 },
    { account_id: 'a', occurred_at: '2026-12-01T11:00:00Z', source: 'onlymonster', page_views: 35, clicks: 35 },
  ], day);
  assert.deepEqual(rows, [{ account_id: 'a', day: '2026-12-01', page_views: 100, clicks: 40 }]);
});

test('without GAML, redirect gives opens and OnlyMonsters gives clicks; checkpoints are ignored', () => {
  const rows = preferredLinkRows([
    { account_id: 'a', occurred_at: '2026-12-02T10:00:00Z', source: 'safari_redirect', page_views: 1, clicks: 1 },
    { account_id: 'a', occurred_at: '2026-12-02T12:00:00Z', source: 'safari_redirect', page_views: 1, clicks: 1 },
    { account_id: 'a', occurred_at: '2026-12-02T13:00:00Z', source: 'onlymonster', page_views: 5, clicks: 5 },
    { account_id: 'a', occurred_at: '2026-12-02T13:00:00Z', source: 'onlymonster_checkpoint', page_views: 9000, clicks: 9000 },
  ], day);
  assert.deepEqual(rows, [{ account_id: 'a', day: '2026-12-02', page_views: 2, clicks: 5 }]);
});

test('sub category comes from the stored OnlyMonsters action', () => {
  assert.equal(trackerSubCategory('subscribe'), 'new');
  assert.equal(trackerSubCategory('Return'), 'returning');
  assert.equal(trackerSubCategory('prolong'), 'unclassified');
  assert.equal(trackerSubCategory(null), 'unclassified');
});

test('Instagram followers only from RocketAPI, one value per day', () => {
  const history = followerHistory([
    { account_id: 'ig', metric_date: '2026-10-22', followers: 900, source: 'socialview' },
    { account_id: 'ig', metric_date: '2026-10-22', followers: 1000, source: 'rocketapi' },
    { account_id: 'ig', metric_date: '2026-10-23', followers: 1010, source: 'rocketapi' },
    { account_id: 'tt', metric_date: '2026-10-23', followers: 50, source: 'socialview' },
  ], id => id === 'ig' ? 'INSTAGRAM' : 'TIKTOK');
  assert.deepEqual(history.get('ig'), [{ day: '2026-10-22', followers: 1000 }, { day: '2026-10-23', followers: 1010 }]);
  assert.deepEqual(history.get('tt'), [{ day: '2026-10-23', followers: 50 }]);
});
