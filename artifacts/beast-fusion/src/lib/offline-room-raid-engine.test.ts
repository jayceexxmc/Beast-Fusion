import assert from 'node:assert/strict';
import test from 'node:test';
import { OFFLINE_ROOM_RAID_TEMPLATES } from './offline-raid-catalog';
import {
  attachOfflineRoomRaidClaim,
  createOfflineRoomRaidRun,
  offlineRoomRaidReward,
  offlineRoomRaidRewardPreview,
  strikeOfflineRoomRaid,
} from './offline-room-raid-engine';
import type { OfflineRoomRaidClaimReceipt } from './data-providers/contracts';

const hardTemplate = OFFLINE_ROOM_RAID_TEMPLATES.find(({ defaultDifficultyId }) => defaultDifficultyId === 'hard')!;

function sequenceRandom(values: number[]): () => number {
  let index = 0;
  return () => values[index++ % values.length]!;
}

const playerPet = {
  id: 'pet-1',
  name: 'Red Panda',
  level: 3,
  category: 'Animal',
  rarity: 'Uncommon',
  elements: ['Air', 'Earth'],
};

test('an offline raid locks template difficulty and includes simulated teammates in HP and rewards', () => {
  const run = createOfflineRoomRaidRun(hardTemplate, playerPet, 'raid-run', sequenceRandom([0]));
  assert.equal(run.difficultyId, hardTemplate.defaultDifficultyId);
  assert.equal(run.bots.length, 1);
  assert.equal(run.maxHp, 120_000);
  assert.equal(run.bots[0]?.petLevel, 1);

  assert.equal(offlineRoomRaidReward(run, hardTemplate), null);
  const rewardPreview = offlineRoomRaidRewardPreview(run, hardTemplate);
  assert.equal(rewardPreview?.bonusPercent, 20);
  const reward = offlineRoomRaidReward({ ...run, status: 'defeated' }, hardTemplate);
  assert.deepEqual(reward, {
    coins: 3_600,
    accountXp: 3_600,
    petXp: 3_600,
    fusionCells: 3,
    bonusPercent: 20,
    petPills: hardTemplate.petPills,
    cosmetics: hardTemplate.cosmetics,
  });
});

test('squad strikes apply boosted elements and mythical damage', () => {
  const template = {
    ...hardTemplate,
    boostedElements: ['Air'],
  };
  const run = createOfflineRoomRaidRun(template, {
    ...playerPet,
    rarity: 'Mythical',
  }, 'mythic-raid', sequenceRandom([0]));
  const next = strikeOfflineRoomRaid(run, template);
  assert.equal(next.playerDamage, 360);
  assert.equal(next.bots[0]?.damage, 80);
  assert.equal(next.totalDamage, 440);
});

test('victories can be claimed once and cannot receive another strike', () => {
  const run = createOfflineRoomRaidRun(hardTemplate, playerPet, 'victory', sequenceRandom([0]));
  const victory = strikeOfflineRoomRaid({ ...run, maxHp: 1 }, hardTemplate);
  assert.equal(victory.status, 'defeated');
  assert.throws(() => strikeOfflineRoomRaid(victory, hardTemplate), /not accepting/i);

  const receipt: OfflineRoomRaidClaimReceipt = {
    pet: { pet_id: playerPet.id, data: { level: playerPet.level }, updated_at: '2026-12-07T00:00:00.000Z' },
    balance: 3_600,
    totalXp: 3_600,
    accountLevel: 1,
    coins: 3_600,
    accountXp: 3_600,
    petXp: 3_600,
    fusionCells: 3,
    petPills: 0,
    levelUpCoins: 0,
    bonusPercent: 20,
    cosmetics: [],
    duplicate: false,
  };
  const claimed = attachOfflineRoomRaidClaim(victory, receipt);
  assert.equal(claimed.status, 'claimed');
  assert.equal(claimed.claimReceipt, receipt);
  assert.throws(() => attachOfflineRoomRaidClaim(claimed, receipt), /unclaimed/i);
});
