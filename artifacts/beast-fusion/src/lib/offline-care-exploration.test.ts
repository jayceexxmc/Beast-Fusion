import assert from 'node:assert/strict';
import test from 'node:test';
import {
  offlineExplorationChoice,
  resolveOfflineExplorationTap,
  resolveOfflineExplorationReturn,
  resolveOfflineExplorationStart,
} from './offline-care-exploration';

const baseTime = '2026-12-07T00:00:00.000Z';
const pet = {
  level: 1,
  xp: 40,
  hunger: 80,
  last_tick: baseTime,
  hunger_updated_at: baseTime,
};

test('exploration tiers use the game unlock levels and duration bands', () => {
  assert.deepEqual(offlineExplorationChoice('short', 1), {
    tier: 'short',
    unlockLevel: 1,
    minMinutes: 1,
    maxMinutes: 10,
    label: 'Short',
  });
  assert.throws(() => offlineExplorationChoice('long', 9), /level 10/i);
  assert.equal(offlineExplorationChoice('level_100', 150).maxMinutes, 480);
});

test('starting a trip applies passive tick, spends hunger, and stores a durable deadline', () => {
  const result = resolveOfflineExplorationStart(
    { ...pet, hunger: 50 },
    baseTime,
    'short',
    '2026-12-07T02:00:00.000Z',
    'trip-1',
    false,
    () => 0,
  );
  assert.equal(result.exploration.minutes, 1);
  assert.equal(result.exploration.endsAt, '2026-12-07T02:01:00.000Z');
  assert.equal(result.hungerAfter, 20);
  assert.equal(result.petData.xp, 60);
  assert.equal(result.passiveXp, 20);
  assert.throws(
    () => resolveOfflineExplorationStart(pet, baseTime, 'short', baseTime, 'trip-2', true, () => 0),
    /already out exploring/i,
  );
  assert.throws(
    () => resolveOfflineExplorationStart({ ...pet, hunger: 30 }, baseTime, 'short', '2026-12-07T06:00:00.000Z', 'trip-3', false, () => 0),
    /hunger is above 20/i,
  );
});

test('exploration cannot return before its saved deadline', () => {
  const started = resolveOfflineExplorationStart(
    pet,
    baseTime,
    'short',
    baseTime,
    'trip-early',
    false,
    () => 0,
  );
  assert.throws(
    () => resolveOfflineExplorationReturn(
      started.petData,
      baseTime,
      baseTime,
      () => 500,
      [],
    ),
    /still exploring/i,
  );
});

test('saved home taps reach the per-minute threshold and allow an early return', () => {
  const petWithTrip = {
    ...pet,
    exploration: {
      id: 'trip-tap',
      tier: 'short',
      minutes: 2,
      requiredTaps: 40,
      taps: 39,
      startedAt: baseTime,
      endsAt: '2026-12-07T00:02:00.000Z',
    },
  };
  const tapped = resolveOfflineExplorationTap(petWithTrip, 'trip-tap', 1);
  assert.equal(tapped.exploration.taps, 40);
  const returned = resolveOfflineExplorationReturn(
    tapped.petData,
    baseTime,
    baseTime,
    (max) => (max === 10_000 ? 500 : 0),
    [],
  );
  assert.equal(returned.petData.exploration, null);
  assert.throws(
    () => resolveOfflineExplorationTap(petWithTrip, 'another-trip', 1),
    /no longer active/i,
  );
  assert.throws(
    () => resolveOfflineExplorationTap(petWithTrip, 'trip-tap', 61),
    /between 1 and 60/i,
  );
});

test('injury outcome gives no trip reward and stores a two-hour recovery time', () => {
  const result = resolveOfflineExplorationReturn(
    {
      ...pet,
      exploration: {
        id: 'trip-injury',
        tier: 'short',
        minutes: 5,
        startedAt: baseTime,
        endsAt: '2026-12-07T00:05:00.000Z',
      },
    },
    baseTime,
    '2026-12-07T00:05:00.000Z',
    () => 0,
    [],
  );
  assert.equal(result.rewardKind, 'injury');
  assert.equal(result.injuryUntil, '2026-12-07T02:05:00.000Z');
  assert.equal(result.accountXp, 0);
  assert.equal(result.petXp, 0);
  assert.equal(result.petData.exploration, null);
});

test('coin and food rewards follow duration ranges and retain guaranteed XP', () => {
  const exploration = {
    id: 'trip-reward',
    tier: 'short',
    minutes: 4,
    startedAt: baseTime,
    endsAt: '2026-12-07T00:04:00.000Z',
  };
  const coinResult = resolveOfflineExplorationReturn(
    { ...pet, exploration },
    baseTime,
    exploration.endsAt,
    (max) => (max === 10_000 ? 500 : 0),
    [],
  );
  assert.equal(coinResult.rewardKind, 'coins');
  assert.equal(coinResult.coins, 16);
  assert.equal(coinResult.accountXp, 20);
  assert.equal(coinResult.petXp, 20);

  const foodResult = resolveOfflineExplorationReturn(
    { ...pet, exploration },
    baseTime,
    exploration.endsAt,
    (max) => (max === 10_000 ? 3_160 : 0),
    [],
  );
  assert.equal(foodResult.rewardKind, 'food');
  assert.equal(foodResult.food, 2);
  assert.equal(foodResult.accountXp, 20);
  assert.equal(foodResult.petXp, 20);
});

test('Pet XP bonus and local card-copy rewards are resolved without external content', () => {
  const exploration = {
    id: 'trip-bonus',
    tier: 'short',
    minutes: 4,
    startedAt: baseTime,
    endsAt: '2026-12-07T00:04:00.000Z',
  };
  const xpResult = resolveOfflineExplorationReturn(
    { ...pet, exploration },
    baseTime,
    exploration.endsAt,
    (max) => (max === 10_000 ? 5_440 : 0),
    [],
  );
  assert.equal(xpResult.rewardKind, 'pet_xp');
  assert.equal(xpResult.petXp, 46);

  const cardResult = resolveOfflineExplorationReturn(
    { ...pet, exploration },
    baseTime,
    exploration.endsAt,
    (max) => (max === 10_000 ? 9_500 : 0),
    [{
      cardId: 'animal-1',
      name: 'Tiger',
      element: 'Earth',
      power: 4,
      rarity: 'common',
      species: 'Tiger',
      art_seed: 1,
    }],
  );
  assert.equal(cardResult.rewardKind, 'animal_card');
  assert.equal(cardResult.cardId, 'animal-1');
  assert.equal(cardResult.card?.species, 'Tiger');
});
