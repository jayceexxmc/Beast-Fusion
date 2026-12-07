import type { Rarity } from './beast-db';

export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'];
export const CARD_RARITIES: Rarity[] = [...RARITIES, 'one_of_one'];
export const RARITY_LABEL: Record<Rarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
  mythical: 'Mythical',
  one_of_one: '1/1',
};

export function normalizeRarity(r?: string | null): Rarity {
  const normalized = r === '1/1' ? 'one_of_one' : r || '';
  return (CARD_RARITIES as string[]).includes(normalized) ? normalized as Rarity : 'common';
}
