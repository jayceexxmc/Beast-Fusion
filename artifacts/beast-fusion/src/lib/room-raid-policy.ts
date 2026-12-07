export type RoomRaidDifficultyId = 'easy' | 'normal' | 'hard' | 'legendary' | 'nightmare';

export type RoomRaidDifficultyRewards = {
  coins: number;
  cells: number;
  account_xp: number;
  pet_xp: number;
};

export type RoomRaidDifficulty = {
  id: RoomRaidDifficultyId;
  label: string;
  base_hp: number;
  hp_per_pet_level: number;
  base_rewards: RoomRaidDifficultyRewards;
};

export const ROOM_RAID_DIFFICULTIES: RoomRaidDifficulty[] = [
  { id: 'easy', label: 'Easy', base_hp: 25_000, hp_per_pet_level: 1_250, base_rewards: { coins: 1_000, cells: 1, account_xp: 1_000, pet_xp: 1_000 } },
  { id: 'normal', label: 'Normal', base_hp: 50_000, hp_per_pet_level: 2_500, base_rewards: { coins: 2_000, cells: 2, account_xp: 2_000, pet_xp: 2_000 } },
  { id: 'hard', label: 'Hard', base_hp: 100_000, hp_per_pet_level: 5_000, base_rewards: { coins: 3_000, cells: 3, account_xp: 3_000, pet_xp: 3_000 } },
  { id: 'legendary', label: 'Legendary', base_hp: 250_000, hp_per_pet_level: 12_500, base_rewards: { coins: 5_000, cells: 4, account_xp: 5_000, pet_xp: 5_000 } },
  { id: 'nightmare', label: 'Nightmare', base_hp: 500_000, hp_per_pet_level: 25_000, base_rewards: { coins: 10_000, cells: 5, account_xp: 10_000, pet_xp: 10_000 } },
];

export const DEFAULT_ROOM_RAID_DIFFICULTY: RoomRaidDifficultyId = 'hard';

export type RoomRaidRewardAmounts = {
  coins: number;
  account_xp: number;
  pet_xp: number;
};

export function roomRaidRewardsForDifficulty<T extends RoomRaidRewardAmounts & { cells: number; pet_pills?: number }>(
  templateRewards: T,
  difficulty: RoomRaidDifficulty,
): T {
  return { ...templateRewards, ...difficulty.base_rewards };
}

export function roomRaidTemplatePreset<T extends RoomRaidRewardAmounts & { cells: number; pet_pills?: number }>(
  templateRewards: T,
  difficulty: RoomRaidDifficulty,
): { base_hp: number; rewards: T } {
  return {
    base_hp: difficulty.base_hp,
    rewards: roomRaidRewardsForDifficulty(templateRewards, difficulty),
  };
}

export function roomRaidRewardBonusSteps(participantCount: number, petLevel: number): number {
  const additionalParticipants = Math.max(0, Math.trunc(participantCount) - 1);
  const levelMilestones = Math.floor(Math.max(0, Math.trunc(petLevel)) / 50);
  return additionalParticipants + levelMilestones;
}

export function roomRaidRewardPreview<T extends RoomRaidRewardAmounts>(
  baseRewards: T,
  participantCount: number,
  petLevel: number,
): T & {
  raid_reward_bonus_percent: number;
  raid_reward_multiplier: number;
  reward_pet_level: number;
  reward_participant_count: number;
} {
  const steps = roomRaidRewardBonusSteps(participantCount, petLevel);
  const multiplier = 1 + steps * 0.2;
  const reward = (amount: number) => Math.min(2_147_483_647, Math.floor(Math.max(0, amount) * multiplier));

  return {
    ...baseRewards,
    coins: reward(baseRewards.coins),
    account_xp: reward(baseRewards.account_xp),
    pet_xp: reward(baseRewards.pet_xp),
    raid_reward_bonus_percent: steps * 20,
    raid_reward_multiplier: multiplier,
    reward_pet_level: Math.max(0, Math.trunc(petLevel)),
    reward_participant_count: Math.max(1, Math.trunc(participantCount)),
  };
}

export function roomRaidProjectedHp(difficulty: RoomRaidDifficulty, petLevels: number[]): number {
  const combinedPetLevels = petLevels.reduce((sum, level) => sum + Math.max(0, Math.trunc(level)), 0);
  return difficulty.base_hp + difficulty.hp_per_pet_level * combinedPetLevels;
}
