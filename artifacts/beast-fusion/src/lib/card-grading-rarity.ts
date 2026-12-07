import type { CardRecord, Rarity } from './beast-db';

export const CUSTOM_CARD_GRADING_RARITIES = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
  'mythical',
] as const satisfies readonly Rarity[];

export type CustomCardGradingRarity = typeof CUSTOM_CARD_GRADING_RARITIES[number];

export function isCustomCardGradingRarity(value: unknown): value is CustomCardGradingRarity {
  return typeof value === 'string'
    && CUSTOM_CARD_GRADING_RARITIES.includes(value as CustomCardGradingRarity);
}

export function customCardGradingRarityOptions(current: Rarity | undefined): CustomCardGradingRarity[] {
  return CUSTOM_CARD_GRADING_RARITIES.filter(rarity => rarity !== current);
}

export function customCardGradingRarityLabel(rarity: Rarity): string {
  if (rarity === 'one_of_one') return 'One of One';
  return rarity[0].toUpperCase() + rarity.slice(1);
}

export function canChangeCustomCardRarity(card: Pick<
  CardRecord,
  'is_custom_card' | 'custom_rarity_change_used' | 'category' | 'graded_copies'
>, ungradedCopies: number): boolean {
  return card.is_custom_card === true
    && card.custom_rarity_change_used !== true
    && card.category !== 'Fakimal'
    && ungradedCopies > 0
    && (card.graded_copies?.length ?? 0) === 0;
}
