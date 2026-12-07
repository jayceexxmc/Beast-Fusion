export const TROPHY_WARS_XP_PER_LEVEL = 100;
export const TROPHY_WARS_LEVELS_PER_UPGRADE = 10;
export const TROPHY_WARS_UPGRADE_COIN_COST = 1_000;

export function trophyWarsLevel(xpTotal: number): number {
  return 1 + Math.floor(Math.max(0, xpTotal) / TROPHY_WARS_XP_PER_LEVEL);
}

export function trophyWarsNewLevelTrophyIds(
  trophyIds: readonly string[],
  xpBeforeByTrophy: Readonly<Record<string, number>>,
  progressAfter: readonly { trophy_id: string; xp_total: number }[],
): string[] {
  const xpAfterByTrophy = new Map(progressAfter.map(({ trophy_id, xp_total }) => [trophy_id, xp_total]));
  return [...new Set(trophyIds)].filter((trophyId) => {
    const xpBefore = xpBeforeByTrophy[trophyId] ?? 0;
    const xpAfter = xpAfterByTrophy.get(trophyId) ?? xpBefore;
    return trophyWarsLevel(xpAfter) > trophyWarsLevel(xpBefore);
  });
}

export function trophyWarsXpWithinLevel(xpTotal: number): number {
  return Math.max(0, xpTotal) % TROPHY_WARS_XP_PER_LEVEL;
}

export function trophyWarsUpgradeXpRequirement(upgradesUsed: number): number {
  return (Math.max(0, Math.floor(upgradesUsed)) + 1)
    * TROPHY_WARS_XP_PER_LEVEL * TROPHY_WARS_LEVELS_PER_UPGRADE;
}

export function trophyWarsUpgradeReady(xpTotal: number, upgradesUsed: number): boolean {
  return xpTotal >= trophyWarsUpgradeXpRequirement(upgradesUsed);
}

export function trophyWarsMatchXp(won: boolean, personalKnockouts: number, personalBaseHits: number): number {
  return (won ? 30 : 10)
    + Math.max(0, Math.floor(personalKnockouts)) * 5
    + Math.max(0, Math.floor(personalBaseHits)) * 10;
}
