import {
  petPillCostForLevels,
  petPillMaxLevelsAffordable,
} from './pet-pill-policy';

export function offlinePetXpRequiredForNextLevel(level: number): number {
  if (!Number.isSafeInteger(level) || level < 1) {
    throw new Error('Pet level must be a positive safe integer.');
  }
  const required = 800 + (level - 1) * 80;
  if (!Number.isSafeInteger(required)) {
    throw new Error('Pet level is too high to calculate its XP requirement safely.');
  }
  return required;
}

export type OfflinePetTrainingStat =
  | 'strength'
  | 'luck'
  | 'beauty'
  | 'speed'
  | 'endurance';

export type OfflinePetTrainingStats = Record<OfflinePetTrainingStat, number>;

export type OfflinePetLevelClaimProgress = {
  petData: Record<string, unknown>;
  claimedLevels: number[];
  moreLevelsReady: boolean;
};

const TRAINING_STATS: OfflinePetTrainingStat[] = [
  'strength',
  'luck',
  'beauty',
  'speed',
  'endurance',
];

function nonNegativeSafeInteger(value: unknown, field: string): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0) {
    throw new Error(`The saved companion has an invalid ${field}.`);
  }
  return result;
}

function levelCountWithinXp(level: number, xp: number): number {
  if (!Number.isSafeInteger(level) || level < 1) {
    throw new Error('Pet level must be a positive safe integer.');
  }
  const availableXp = BigInt(nonNegativeSafeInteger(xp, 'Pet XP'));
  const currentLevel = BigInt(level);
  let low = 0n;
  let high = availableXp / 800n;
  const maximum = BigInt(Number.MAX_SAFE_INTEGER - level);
  if (high > maximum) high = maximum;

  while (low < high) {
    const middle = (low + high + 1n) / 2n;
    const cost = middle * (800n + 80n * (currentLevel - 1n))
      + 40n * middle * (middle - 1n);
    if (cost <= availableXp) low = middle;
    else high = middle - 1n;
  }
  return Number(low);
}

export function offlinePetLevelsReady(petData: Record<string, unknown>): number {
  const level = nonNegativeSafeInteger(petData.level, 'level');
  if (level < 1) throw new Error('The saved companion has an invalid level.');
  return levelCountWithinXp(level, nonNegativeSafeInteger(petData.xp, 'Pet XP'));
}

export function resolveOfflinePetLevelClaims(
  currentPet: Record<string, unknown>,
  claimAll: boolean,
): OfflinePetLevelClaimProgress {
  const startingLevel = nonNegativeSafeInteger(currentPet.level, 'level');
  if (startingLevel < 1) throw new Error('The saved companion has an invalid level.');
  let xp = nonNegativeSafeInteger(currentPet.xp, 'Pet XP');
  let level = startingLevel;
  const availableLevels = levelCountWithinXp(level, xp);
  const claimCount = Math.min(availableLevels, claimAll ? 5 : 1);
  if (claimCount < 1) throw new Error('No pet level rewards are ready to claim.');

  const claimedLevels: number[] = [];
  for (let index = 0; index < claimCount; index += 1) {
    xp -= offlinePetXpRequiredForNextLevel(level);
    level += 1;
    claimedLevels.push(level);
  }

  return {
    petData: { ...currentPet, level, xp },
    claimedLevels,
    moreLevelsReady: availableLevels > claimCount,
  };
}

export function offlinePetTrainingStats(
  petData: Record<string, unknown>,
): OfflinePetTrainingStats {
  const raw = petData.training_stats;
  const record = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  return Object.fromEntries(
    TRAINING_STATS.map((stat) => [stat, nonNegativeSafeInteger(record[stat] ?? 0, `${stat} training points`)]),
  ) as OfflinePetTrainingStats;
}

export function offlinePetTrainingSummary(
  petData: Record<string, unknown>,
): {
  stats: OfflinePetTrainingStats;
  level: number;
  earnedPoints: number;
  spentPoints: number;
  availablePoints: number;
} {
  const level = nonNegativeSafeInteger(petData.level, 'level');
  if (level < 1) throw new Error('The saved companion has an invalid level.');
  const stats = offlinePetTrainingStats(petData);
  const spentPoints = TRAINING_STATS.reduce((total, stat) => total + stats[stat], 0);
  const earnedPoints = level - 1;
  return {
    stats,
    level,
    earnedPoints,
    spentPoints,
    availablePoints: Math.max(0, earnedPoints - spentPoints),
  };
}

export function resolveOfflinePetTrainingInvestment(
  currentPet: Record<string, unknown>,
  stat: OfflinePetTrainingStat,
): {
  petData: Record<string, unknown>;
  stats: OfflinePetTrainingStats;
  level: number;
  earnedPoints: number;
  spentPoints: number;
  availablePoints: number;
} {
  if (!TRAINING_STATS.includes(stat)) throw new Error('Choose a valid pet training stat.');
  const summary = offlinePetTrainingSummary(currentPet);
  if (summary.availablePoints < 1) {
    throw new Error('Earn another pet level to get a training point.');
  }
  const otherStats = TRAINING_STATS.filter((entry) => entry !== 'luck');
  const otherPoints = otherStats.reduce((total, entry) => total + summary.stats[entry], 0);
  if (stat === 'luck' && summary.stats.luck >= otherPoints) {
    throw new Error('Train another stat before increasing Luck.');
  }
  const stats = { ...summary.stats, [stat]: summary.stats[stat] + 1 };
  const spentPoints = summary.spentPoints + 1;
  return {
    petData: { ...currentPet, training_stats: stats },
    stats,
    level: summary.level,
    earnedPoints: summary.earnedPoints,
    spentPoints,
    availablePoints: Math.max(0, summary.earnedPoints - spentPoints),
  };
}

export { petPillCostForLevels, petPillMaxLevelsAffordable };
