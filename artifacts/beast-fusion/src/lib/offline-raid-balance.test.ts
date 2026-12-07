import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFLINE_RAID_DIFFICULTIES,
  offlineRaidRewardForPlayer,
  offlineRaidStartingHp,
  type OfflineRaidParticipant,
} from './offline-raid-balance';

const participant = (
  playerId: string,
  petLevel: number,
  options: Partial<OfflineRaidParticipant> = {},
): OfflineRaidParticipant => ({
  playerId,
  petLevel,
  isBot: false,
  eligibleForRewards: true,
  ...options,
});

test('offline raid tiers use half base HP and one-quarter pet-level scaling', () => {
  assert.deepEqual(
    OFFLINE_RAID_DIFFICULTIES.map(({ id, baseHp, hpPerPetLevel, baseReward }) => [
      id,
      baseHp,
      hpPerPetLevel,
      baseReward.coins,
      baseReward.accountXp,
      baseReward.petXp,
      baseReward.fusionCells,
    ]),
    [
      ['easy', 25_000, 1_250, 1_000, 1_000, 1_000, 1],
      ['normal', 50_000, 2_500, 2_000, 2_000, 2_000, 2],
      ['hard', 100_000, 5_000, 3_000, 3_000, 3_000, 3],
      ['legendary', 250_000, 12_500, 5_000, 5_000, 5_000, 4],
      ['nightmare', 500_000, 25_000, 10_000, 10_000, 10_000, 5],
    ],
  );
});

test('offline raid HP adds each joined pet level once', () => {
  const hard = OFFLINE_RAID_DIFFICULTIES.find(({ id }) => id === 'hard')!;
  assert.equal(
    offlineRaidStartingHp(hard, [participant('player-1', 50), participant('player-2', 2)]),
    360_000,
  );
  assert.equal(
    offlineRaidStartingHp(hard, [participant('player-1', 50), participant('player-2', 2)])
      - offlineRaidStartingHp(hard, [participant('player-1', 50)]),
    10_000,
  );
});

test('resigned players still count once toward raid HP and the shared reward bonus', () => {
  const normal = OFFLINE_RAID_DIFFICULTIES.find(({ id }) => id === 'normal')!;
  const roster = [
    participant('player-1', 1),
    participant('player-2', 9, { eligibleForRewards: false }),
    participant('player-2', 20, { eligibleForRewards: false }),
  ];

  assert.equal(offlineRaidStartingHp(normal, roster), 75_000);
  assert.deepEqual(offlineRaidRewardForPlayer(normal, roster, 'player-1'), {
    coins: 2_400,
    accountXp: 2_400,
    petXp: 2_400,
    fusionCells: 2,
    bonusPercent: 20,
  });
  assert.equal(offlineRaidRewardForPlayer(normal, roster, 'player-2'), null);
});

test('every full 50 pet levels adds a separate 20 percent to eligible rewards', () => {
  const hard = OFFLINE_RAID_DIFFICULTIES.find(({ id }) => id === 'hard')!;
  assert.deepEqual(offlineRaidRewardForPlayer(
    hard,
    [participant('player-1', 100)],
    'player-1',
  ), {
    coins: 4_200,
    accountXp: 4_200,
    petXp: 4_200,
    fusionCells: 3,
    bonusPercent: 40,
  });
});

test('simulated raid bots never receive rewards', () => {
  const easy = OFFLINE_RAID_DIFFICULTIES[0]!;
  const roster = [participant('bot-1', 50, { isBot: true })];
  assert.equal(offlineRaidRewardForPlayer(easy, roster, 'bot-1'), null);
});
