import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFLINE_RAID_DIFFICULTIES,
  offlineRaidStartingHp,
} from '../../../beast-fusion-mobile/lib/raid-balance';

test('offline raid tiers use half base HP and one-quarter pet-level scaling', () => {
  assert.deepEqual(
    OFFLINE_RAID_DIFFICULTIES.map(({ id, baseHp, hpPerPetLevel }) => [
      id,
      baseHp,
      hpPerPetLevel,
    ]),
    [
      ['easy', 25_000, 1_250],
      ['normal', 50_000, 2_500],
      ['hard', 100_000, 5_000],
      ['legendary', 250_000, 12_500],
      ['nightmare', 500_000, 25_000],
    ],
  );
});

test('offline raid HP adds each joined pet level once', () => {
  const hard = OFFLINE_RAID_DIFFICULTIES.find(({ id }) => id === 'hard')!;
  assert.equal(offlineRaidStartingHp(hard, [50, 2]), 360_000);
  assert.equal(
    offlineRaidStartingHp(hard, [50, 2]) - offlineRaidStartingHp(hard, [50]),
    10_000,
  );
});
