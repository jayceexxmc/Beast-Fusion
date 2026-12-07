import assert from 'node:assert/strict';
import test from 'node:test';
import {
  trophyWarsLevel,
  trophyWarsMatchXp,
  trophyWarsNewLevelTrophyIds,
  trophyWarsUpgradeReady,
  trophyWarsUpgradeXpRequirement,
  trophyWarsXpWithinLevel,
} from './trophy-wars-progression';

test('Trophy Wars trophies gain one level for each 100 XP', () => {
  assert.equal(trophyWarsLevel(0), 1);
  assert.equal(trophyWarsLevel(99), 1);
  assert.equal(trophyWarsLevel(100), 2);
  assert.equal(trophyWarsLevel(999), 10);
  assert.equal(trophyWarsLevel(1_000), 11);
  assert.equal(trophyWarsXpWithinLevel(1_099), 99);
});

test('match result level-up markers only include trophies crossing a level threshold', () => {
  assert.deepEqual(
    trophyWarsNewLevelTrophyIds(
      ['near-level', 'no-level', 'already-higher', 'no-xp', 'near-level'],
      { 'near-level': 95, 'no-level': 40, 'already-higher': 100, 'no-xp': 0 },
      [
        { trophy_id: 'near-level', xp_total: 125 },
        { trophy_id: 'no-level', xp_total: 70 },
        { trophy_id: 'already-higher', xp_total: 130 },
        { trophy_id: 'no-xp', xp_total: 25 },
      ],
    ),
    ['near-level'],
  );
});

test('upgrades unlock every ten levels and use the next cumulative XP threshold', () => {
  assert.equal(trophyWarsUpgradeXpRequirement(0), 1_000);
  assert.equal(trophyWarsUpgradeReady(999, 0), false);
  assert.equal(trophyWarsUpgradeReady(1_000, 0), true);
  assert.equal(trophyWarsUpgradeXpRequirement(1), 2_000);
  assert.equal(trophyWarsUpgradeReady(1_999, 1), false);
  assert.equal(trophyWarsUpgradeReady(2_000, 1), true);
});

test('fielded trophies receive match XP plus their own knockout and base-hit bonuses', () => {
  assert.equal(trophyWarsMatchXp(true, 0, 0), 30);
  assert.equal(trophyWarsMatchXp(false, 0, 0), 10);
  assert.equal(trophyWarsMatchXp(true, 2, 1), 50);
  assert.equal(trophyWarsMatchXp(false, 3, 2), 45);
});
