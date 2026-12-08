import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveOfflineCareFeed } from './offline-care-feeding';

test('feeding restores hunger, applies passive and bundle XP, and preserves overflow', () => {
  const result = resolveOfflineCareFeed({
    level: 2,
    xp: 870,
    hunger: 65,
    hunger_updated_at: '2026-12-06T22:00:00.000Z',
    last_tick: '2026-12-06T22:00:00.000Z',
    custom_field: 'preserved',
  }, '2026-12-06T22:00:00.000Z', 5, 10, '2026-12-07T00:00:00.000Z', false);

  assert.equal(result.foodConsumed, 5);
  assert.equal(result.passiveXp, 20);
  assert.equal(result.feedXp, 22);
  assert.equal(result.xpAfter, 912);
  assert.equal(result.petData.level, 2);
  assert.equal(result.petData.hunger, 95);
  assert.equal(result.petData.custom_field, 'preserved');
});

test('feeding rejects exploration, insufficient food, and invalid quantities', () => {
  const pet = { level: 1, xp: 0, hunger: 100 };
  const args = [pet, '2026-12-07T00:00:00.000Z', 1, 1, '2026-12-07T00:00:00.000Z'] as const;
  assert.throws(() => resolveOfflineCareFeed(...args, true), /active exploration/i);
  assert.throws(
    () => resolveOfflineCareFeed(pet, '2026-12-07T00:00:00.000Z', 2, 1, '2026-12-07T00:00:00.000Z', false),
    /not enough local food/i,
  );
  assert.throws(
    () => resolveOfflineCareFeed(pet, '2026-12-07T00:00:00.000Z', 0, 1, '2026-12-07T00:00:00.000Z', false),
    /at least one food/i,
  );
});

test('max feeding can grant treat XP while hunger is already full', () => {
  const result = resolveOfflineCareFeed(
    { level: 1, xp: 0, hunger: 100, last_tick: '2026-12-07T00:00:00.000Z' },
    '2026-12-07T00:00:00.000Z',
    7,
    7,
    '2026-12-07T00:00:00.000Z',
    false,
  );
  assert.equal(result.foodConsumed, 7);
  assert.equal(result.feedXp, 30);
  assert.equal(result.hungerAfter, 100);
});
