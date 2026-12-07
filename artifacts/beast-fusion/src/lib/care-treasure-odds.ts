import type { ExplorationTier } from './care-db';

export const CARE_TREASURE_CHANCE_BY_TIER: Readonly<Record<ExplorationTier, number>> = {
  short: 5,
  long: 10,
  deep: 15,
  level_40: 20,
  level_50: 25,
  level_60: 30,
  level_70: 35,
  level_80: 40,
  level_90: 45,
  level_100: 50,
};

export const CARE_ONE_OF_ONE_CHANCE = 0.1;

export function careTreasureChance(tier?: ExplorationTier | null, minutes?: number): number {
  if (tier) return CARE_TREASURE_CHANCE_BY_TIER[tier] ?? 5;
  if (minutes == null || !Number.isFinite(minutes)) return 5;
  if (minutes <= 10) return 5;
  if (minutes <= 30) return 10;
  if (minutes <= 60) return 15;
  if (minutes <= 120) return 20;
  if (minutes <= 180) return 25;
  if (minutes <= 240) return 30;
  if (minutes <= 300) return 35;
  if (minutes <= 360) return 40;
  if (minutes <= 420) return 45;
  return 50;
}
