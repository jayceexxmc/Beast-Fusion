export type FusionRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'mythical';
export type FusionRarityOdds = { rarity: FusionRarity; weight: number; percentage: number };

const FUSION_RARITY_ORDER: FusionRarity[] = ['common', 'uncommon', 'rare', 'epic', 'mythical'];

/**
 * Ticket weights mirror bf_fusion_traits in 129_weighted_fusion_rarity.sql:
 * one base ticket per eligible tier, four tickets at each ingredient's tier,
 * and one at each lower tier. Two-ingredient recipes transfer a fixed share
 * from Common and Uncommon into the Mythic tier.
 */
export function fusionRarityOdds(ingredientRarities: readonly (string | null | undefined)[]): FusionRarityOdds[] {
  if (!ingredientRarities.length) return [];
  const mythicCount = ingredientRarities.filter(rarity => rarity?.toLowerCase() === 'mythical').length;
  const allMythic = mythicCount === ingredientRarities.length;
  let maxTier = allMythic ? FUSION_RARITY_ORDER.length - 1 : FUSION_RARITY_ORDER.length - 2;
  const weights = Array.from({ length: maxTier + 1 }, () => 1);

  ingredientRarities.forEach(rarity => {
    const normalized = rarity?.toLowerCase() ?? 'common';
    const rawTier = normalized === 'legendary'
      ? FUSION_RARITY_ORDER.indexOf('epic')
      : FUSION_RARITY_ORDER.indexOf(normalized as FusionRarity);
    const tier = Math.min(rawTier < 0 ? 0 : rawTier, maxTier);
    for (let lowerTier = 0; lowerTier < tier; lowerTier++) weights[lowerTier] += 1;
    weights[tier] += 4;
  });

  let total = weights.reduce((sum, weight) => sum + weight, 0);
  if (ingredientRarities.length === 2 && mythicCount < 2) {
    const mythicPercentage = mythicCount === 1 ? 25 : 5;
    const commonWeight = weights[0]!;
    const uncommonWeight = weights[1]!;
    const donorWeight = commonWeight + uncommonWeight;
    const mythicWeight = total * mythicPercentage / 100;
    if (donorWeight < mythicWeight) throw new Error('Common and Uncommon weights cannot fund the Mythic fusion chance.');
    weights[0] = commonWeight - mythicWeight * commonWeight / donorWeight;
    weights[1] = uncommonWeight - mythicWeight * uncommonWeight / donorWeight;
    weights.push(mythicWeight);
    maxTier = FUSION_RARITY_ORDER.length - 1;
    total = weights.reduce((sum, weight) => sum + weight, 0);
  }

  return FUSION_RARITY_ORDER.slice(0, maxTier + 1).map((rarity, index) => ({
    rarity,
    weight: weights[index]!,
    percentage: weights[index]! * 100 / total,
  }));
}
