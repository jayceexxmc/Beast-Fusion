export type OfflineRaidDifficultyId =
  | 'easy'
  | 'normal'
  | 'hard'
  | 'legendary'
  | 'nightmare';

export type OfflineRaidDifficulty = {
  id: OfflineRaidDifficultyId;
  label: string;
  baseHp: number;
  hpPerPetLevel: number;
  baseReward: OfflineRaidReward;
};

export type OfflineRaidReward = {
  coins: number;
  accountXp: number;
  petXp: number;
  fusionCells: number;
};

export type OfflineRaidParticipant = {
  playerId: string;
  petLevel: number;
  isBot: boolean;
  eligibleForRewards: boolean;
};

export type OfflineRaidRewardReceipt = OfflineRaidReward & {
  bonusPercent: number;
};

export const OFFLINE_RAID_DIFFICULTIES: OfflineRaidDifficulty[] = [
  {
    id: 'easy',
    label: 'Easy',
    baseHp: 25_000,
    hpPerPetLevel: 1_250,
    baseReward: { coins: 1_000, accountXp: 1_000, petXp: 1_000, fusionCells: 1 },
  },
  {
    id: 'normal',
    label: 'Normal',
    baseHp: 50_000,
    hpPerPetLevel: 2_500,
    baseReward: { coins: 2_000, accountXp: 2_000, petXp: 2_000, fusionCells: 2 },
  },
  {
    id: 'hard',
    label: 'Hard',
    baseHp: 100_000,
    hpPerPetLevel: 5_000,
    baseReward: { coins: 3_000, accountXp: 3_000, petXp: 3_000, fusionCells: 3 },
  },
  {
    id: 'legendary',
    label: 'Legendary',
    baseHp: 250_000,
    hpPerPetLevel: 12_500,
    baseReward: { coins: 5_000, accountXp: 5_000, petXp: 5_000, fusionCells: 4 },
  },
  {
    id: 'nightmare',
    label: 'Nightmare',
    baseHp: 500_000,
    hpPerPetLevel: 25_000,
    baseReward: { coins: 10_000, accountXp: 10_000, petXp: 10_000, fusionCells: 5 },
  },
];

function distinctParticipants(participants: OfflineRaidParticipant[]) {
  const distinct = new Map<string, OfflineRaidParticipant>();
  for (const participant of participants) {
    const playerId = participant.playerId.trim();
    if (!playerId) throw new Error('Raid participants need a player ID.');
    if (!Number.isSafeInteger(participant.petLevel) || participant.petLevel < 0) {
      throw new Error('Raid pet levels must be non-negative safe integers.');
    }
    const existing = distinct.get(playerId);
    if (existing) {
      // Keep the level captured at the first enrollment and never restore
      // reward eligibility after a player resigns from this attempt.
      existing.eligibleForRewards &&= participant.eligibleForRewards;
      continue;
    }
    distinct.set(playerId, { ...participant, playerId });
  }
  return distinct;
}

export function offlineRaidStartingHp(
  difficulty: OfflineRaidDifficulty,
  participants: OfflineRaidParticipant[],
): number {
  const joinedPetLevels = [...distinctParticipants(participants).values()]
    .reduce((total, participant) => total + participant.petLevel, 0);
  return difficulty.baseHp + difficulty.hpPerPetLevel * joinedPetLevels;
}

export function offlineRaidRewardForPlayer(
  difficulty: OfflineRaidDifficulty,
  participants: OfflineRaidParticipant[],
  recipientPlayerId: string,
): OfflineRaidRewardReceipt | null {
  const distinct = distinctParticipants(participants);
  const recipient = distinct.get(recipientPlayerId.trim());
  if (!recipient || recipient.isBot || !recipient.eligibleForRewards) return null;

  const playerBonusPercent = 20 * Math.max(0, distinct.size - 1);
  const petLevelBonusPercent = 20 * Math.floor(recipient.petLevel / 50);
  const bonusPercent = playerBonusPercent + petLevelBonusPercent;
  const multiplier = (100 + bonusPercent) / 100;
  return {
    coins: Math.floor(difficulty.baseReward.coins * multiplier),
    accountXp: Math.floor(difficulty.baseReward.accountXp * multiplier),
    petXp: Math.floor(difficulty.baseReward.petXp * multiplier),
    fusionCells: difficulty.baseReward.fusionCells,
    bonusPercent,
  };
}
