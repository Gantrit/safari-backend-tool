import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountConflicts, cleanRosterInput, rosterLabel, slugify, unassignedAccounts, type RosterCreator } from '../lib/creators.ts';

const c = (p: Partial<RosterCreator>): RosterCreator => ({ slug: 'x', name: 'X', alias: null, om_account_ids: [], active: true, sort: 100, mm_language: 'en', plan_due_dow: 0, team: null, niche: null, ...p });

test('slug from the stage name', () => {
  assert.equal(slugify('Nina 💇🏽‍♀️'), 'nina');
  assert.equal(slugify('Ána María'), 'ana-maria');
  assert.equal(rosterLabel({ name: 'Nina', alias: 'Angelique' }), 'Nina (Angelique)');
});

test('roster form: name required, only known accounts, defaults', () => {
  assert.deepEqual(cleanRosterInput({ name: ' ' }, []), { ok: false, error: 'name' });
  const r = cleanRosterInput({ name: 'Rina', alias: 'Giuliana', om_account_ids: [1, 2, 2, 99], plan_due_dow: 4, mm_language: 'xx' }, [1, 2]);
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual([r.value.slug, r.value.om_account_ids, r.value.plan_due_dow, r.value.mm_language, r.value.active], ['rina', [1, 2], 4, 'en', true]);
});

test('an OnlyMonsters account belongs to one creator only', () => {
  const roster = [c({ slug: 'nina', name: 'Nina', om_account_ids: [1, 2] }), c({ slug: 'lana', name: 'Lana', om_account_ids: [3] })];
  assert.deepEqual(accountConflicts(roster, 'lana', [2, 3]), ['Nina']);
  assert.deepEqual(accountConflicts(roster, 'nina', [1, 2]), []);
  assert.deepEqual(unassignedAccounts([{ om_account_id: 1 }, { om_account_id: 4 }], roster).map(a => a.om_account_id), [4]);
});
