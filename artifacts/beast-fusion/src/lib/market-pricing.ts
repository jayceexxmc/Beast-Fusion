import type { MarketRarity } from './market-db';

export const MARKET_CARD_PRICES: Record<MarketRarity, { newCard: number; duplicate: number }> = {
  common: { newCard: 50, duplicate: 25 },
  uncommon: { newCard: 100, duplicate: 50 },
  rare: { newCard: 500, duplicate: 250 },
  epic: { newCard: 1000, duplicate: 500 },
  legendary: { newCard: 2000, duplicate: 800 },
  mythical: { newCard: 5000, duplicate: 2000 },
};

export function marketCardBasePrice(rarity: MarketRarity, ownedCopies: number) {
  const prices = MARKET_CARD_PRICES[rarity];
  return ownedCopies > 0 ? prices.duplicate : prices.newCard;
}
