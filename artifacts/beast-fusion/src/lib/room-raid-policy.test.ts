import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ROOM_RAID_DIFFICULTY,
  ROOM_RAID_DIFFICULTIES,
  roomRaidProjectedHp,
  roomRaidRewardsForDifficulty,
  roomRaidRewardBonusSteps,
  roomRaidRewardPreview,
  roomRaidTemplatePreset,
} from './room-raid-policy';

test('difficulty settings apply the HP rebalance and keep Hard as the default', () => {
  assert.equal(DEFAULT_ROOM_RAID_DIFFICULTY, 'hard');
  assert.deepEqual(
    ROOM_RAID_DIFFICULTIES.map(({ id, base_hp, hp_per_pet_level, base_rewards }) => [id, base_hp, hp_per_pet_level, base_rewards]),
    [
      ['easy', 25_000, 1_250, { coins: 1_000, cells: 1, account_xp: 1_000, pet_xp: 1_000 }],
      ['normal', 50_000, 2_500, { coins: 2_000, cells: 2, account_xp: 2_000, pet_xp: 2_000 }],
      ['hard', 100_000, 5_000, { coins: 3_000, cells: 3, account_xp: 3_000, pet_xp: 3_000 }],
      ['legendary', 250_000, 12_500, { coins: 5_000, cells: 4, account_xp: 5_000, pet_xp: 5_000 }],
      ['nightmare', 500_000, 25_000, { coins: 10_000, cells: 5, account_xp: 10_000, pet_xp: 10_000 }],
    ],
  );
});

test('boss HP uses the difficulty base plus every joined pet level', () => {
  const hard = ROOM_RAID_DIFFICULTIES.find((item) => item.id === 'hard')!;
  const nightmare = ROOM_RAID_DIFFICULTIES.find((item) => item.id === 'nightmare')!;
  const legendary = ROOM_RAID_DIFFICULTIES.find((item) => item.id === 'legendary')!;
  assert.equal(roomRaidProjectedHp(hard, [116]), 680_000);
  assert.equal(roomRaidProjectedHp(nightmare, [50, 100]), 4_250_000);
  assert.equal(roomRaidProjectedHp(legendary, [50, 100]), 2_125_000);
  assert.equal(roomRaidProjectedHp(hard, [50, 2]) - roomRaidProjectedHp(hard, [50]), 10_000);
});

test('difficulty rewards override only the fixed base amounts and retain admin extras', () => {
  const template = { coins: 250, cells: 9, account_xp: 100, pet_xp: 30, pet_pills: 2, cosmetic_keys: ['style-a'] };
  const hard = ROOM_RAID_DIFFICULTIES.find((item) => item.id === 'hard')!;
  assert.deepEqual(roomRaidRewardsForDifficulty(template, hard), {
    coins: 3_000, cells: 3, account_xp: 3_000, pet_xp: 3_000, pet_pills: 2, cosmetic_keys: ['style-a'],
  });
});

test('admin template presets apply base HP and tier rewards without removing extras', () => {
  const template = {
    coins: 25,
    cells: 8,
    account_xp: 15,
    pet_xp: 5,
    pet_pills: 7,
    cosmetic_key: 'border-1',
    cosmetic_keys: ['border-1', 'sticker-2'],
    catalog_card_id: 'animal-card',
  };
  const nightmare = ROOM_RAID_DIFFICULTIES.find((item) => item.id === 'nightmare')!;
  assert.deepEqual(roomRaidTemplatePreset(template, nightmare), {
    base_hp: 500_000,
    rewards: {
      coins: 10_000,
      cells: 5,
      account_xp: 10_000,
      pet_xp: 10_000,
      pet_pills: 7,
      cosmetic_key: 'border-1',
      cosmetic_keys: ['border-1', 'sticker-2'],
      catalog_card_id: 'animal-card',
    },
  });
});

test('completed pet-level milestones add 20% with floor boundaries', () => {
  assert.deepEqual([49, 50, 99, 100, 150].map((level) => roomRaidRewardBonusSteps(1, level)), [0, 1, 1, 2, 3]);
});

test('each additional player adds 20 percentage points for every eligible contributor', () => {
  const base = { coins: 1_000, account_xp: 1_000, pet_xp: 1_000, cells: 5 };
  const level116Solo = roomRaidRewardPreview(base, 1, 116);
  assert.equal(level116Solo.coins, 1_400);
  assert.equal(level116Solo.account_xp, 1_400);
  assert.equal(level116Solo.pet_xp, 1_400);
  assert.equal(level116Solo.cells, 5);
  assert.equal(roomRaidRewardPreview(base, 3, 0).coins, 1_400);
  assert.equal(roomRaidRewardPreview(base, 3, 0).raid_reward_bonus_percent, 40);
  assert.equal(roomRaidRewardPreview(base, 2, 50).coins, 1_400);
});
