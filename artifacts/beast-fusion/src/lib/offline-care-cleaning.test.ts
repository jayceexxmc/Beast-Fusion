import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveOfflineCareClean } from './offline-care-feeding';

const updatedAt = '2026-12-06T22:00:00.000Z';
const now = '2026-12-07T00:00:00.000Z';

function rolls(...values: number[]) {
  return (maxExclusive: number) => {
    const value = values.shift();
    assert.notEqual(value, undefined);
    assert.ok(value! >= 0 && value! < maxExclusive);
    return value!;
  };
}

test('cleaning grants level-scaled coins, account XP, pet XP, and passive XP', () => {
  const result = resolveOfflineCareClean({
    level: 2,
    xp: 870,
    hunger: 50,
    last_tick: updatedAt,
    hunger_updated_at: updatedAt,
    last_clean_at: null,
  }, updatedAt, now, false, rolls(89, 75));

  assert.equal(result.rewardKind, 'coins');
  assert.equal(result.coins, 102);
  assert.equal(result.fusionCells, 0);
  assert.equal(result.accountXp, 25);
  assert.equal(result.petXp, 10);
  assert.equal(result.passiveXp, 20);
  assert.equal(result.petData.xp, 900);
  assert.equal(result.petData.hunger, 30);
  assert.equal(result.petData.last_clean_at, now);
});

test('cleaning can award level-scaled Fusion Cells or extra XP', () => {
  const cell = resolveOfflineCareClean(
    { level: 100, xp: 0, last_tick: now, hunger_updated_at: now },
    now,
    now,
    false,
    rolls(90),
  );
  assert.equal(cell.rewardKind, 'fusion_cell');
  assert.equal(cell.fusionCells, 2);
  assert.equal(cell.accountXp, 50);
  assert.equal(cell.petXp, 20);

  const extraXp = resolveOfflineCareClean(
    { level: 1, xp: 0, last_tick: now, hunger_updated_at: now },
    now,
    now,
    false,
    rolls(95),
  );
  assert.equal(extraXp.rewardKind, 'extra_xp');
  assert.equal(extraXp.accountXp, 75);
  assert.equal(extraXp.petXp, 60);
});

test('cleaning enforces the per-pet hourly cooldown and exploration lock', () => {
  assert.throws(
    () => resolveOfflineCareClean(
      { level: 1, xp: 0, last_tick: now, last_clean_at: '2026-12-06T23:01:00.000Z' },
      updatedAt,
      now,
      false,
      rolls(0, 0),
    ),
    /once per hour/i,
  );
  assert.throws(
    () => resolveOfflineCareClean(
      { level: 1, xp: 0, last_tick: now },
      now,
      now,
      true,
      rolls(0, 0),
    ),
    /active exploration/i,
  );
});
