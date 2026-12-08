import assert from 'node:assert/strict';
import test from 'node:test';
import {
  offlinePetLevelsReady,
  offlinePetTrainingSummary,
  offlinePetXpRequiredForNextLevel,
  resolveOfflinePetLevelClaims,
  resolveOfflinePetTrainingInvestment,
} from './offline-pet-progression';

test('pet XP requirement follows the current uncapped level curve', () => {
  assert.equal(offlinePetXpRequiredForNextLevel(1), 800);
  assert.equal(offlinePetXpRequiredForNextLevel(2), 880);
  assert.equal(offlinePetXpRequiredForNextLevel(3), 960);
  assert.equal(offlinePetXpRequiredForNextLevel(100), 8_720);
});

test('pet XP requirement rejects invalid or unsafe levels', () => {
  assert.throws(() => offlinePetXpRequiredForNextLevel(0), /positive safe integer/i);
  assert.throws(() => offlinePetXpRequiredForNextLevel(1.5), /positive safe integer/i);
  assert.throws(
    () => offlinePetXpRequiredForNextLevel(Number.MAX_SAFE_INTEGER),
    /too high/i,
  );
});

test('ready levels use the rising XP curve and preserve overflow XP', () => {
  assert.equal(offlinePetLevelsReady({ level: 1, xp: 799 }), 0);
  assert.equal(offlinePetLevelsReady({ level: 1, xp: 800 }), 1);
  assert.equal(offlinePetLevelsReady({ level: 1, xp: 1_840 }), 2);

  const one = resolveOfflinePetLevelClaims({ level: 1, xp: 2_000 }, false);
  assert.deepEqual(one.claimedLevels, [2]);
  assert.equal(one.petData.level, 2);
  assert.equal(one.petData.xp, 1_200);
  assert.equal(one.moreLevelsReady, true);

  const all = resolveOfflinePetLevelClaims({ level: 1, xp: 10_000 }, true);
  assert.deepEqual(all.claimedLevels, [2, 3, 4, 5, 6]);
  assert.equal(all.petData.level, 6);
  assert.equal(all.petData.xp, 5_200);
  assert.equal(all.moreLevelsReady, true);
});

test('pet level claims reject when no reward is ready', () => {
  assert.throws(
    () => resolveOfflinePetLevelClaims({ level: 1, xp: 799 }, false),
    /no pet level rewards are ready/i,
  );
});

test('pet training awards one point per level and enforces the Luck cap', () => {
  const startingPet = {
    level: 4,
    xp: 0,
    training_stats: { strength: 1, luck: 1, beauty: 0, speed: 0, endurance: 0 },
  };
  assert.deepEqual(offlinePetTrainingSummary(startingPet), {
    stats: { strength: 1, luck: 1, beauty: 0, speed: 0, endurance: 0 },
    level: 4,
    earnedPoints: 3,
    spentPoints: 2,
    availablePoints: 1,
  });
  assert.throws(
    () => resolveOfflinePetTrainingInvestment(startingPet, 'luck'),
    /train another stat/i,
  );
  const trained = resolveOfflinePetTrainingInvestment(startingPet, 'beauty');
  assert.equal(trained.stats.beauty, 1);
  assert.equal(trained.availablePoints, 0);
  assert.equal(trained.petData.level, 4);
});
