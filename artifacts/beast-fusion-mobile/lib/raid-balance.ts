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
};

/**
 * Keep this table aligned with website Room Raids. Base HP is halved and the
 * joined-pet level increment is one quarter of its former value.
 */
export const OFFLINE_RAID_DIFFICULTIES: OfflineRaidDifficulty[] = [
  { id: 'easy', label: 'Easy', baseHp: 25_000, hpPerPetLevel: 1_250 },
  { id: 'normal', label: 'Normal', baseHp: 50_000, hpPerPetLevel: 2_500 },
  { id: 'hard', label: 'Hard', baseHp: 100_000, hpPerPetLevel: 5_000 },
  { id: 'legendary', label: 'Legendary', baseHp: 250_000, hpPerPetLevel: 12_500 },
  { id: 'nightmare', label: 'Nightmare', baseHp: 500_000, hpPerPetLevel: 25_000 },
];

export function offlineRaidStartingHp(
  difficulty: OfflineRaidDifficulty,
  petLevels: number[],
): number {
  const joinedLevels = petLevels.reduce(
    (total, level) => total + Math.max(0, Math.floor(level)),
    0,
  );
  return difficulty.baseHp + difficulty.hpPerPetLevel * joinedLevels;
}
