export type CareFeedQuantity = 1 | 5 | 10 | 20 | 'max';

/** Return the available food needed to restore hunger, at 10 hunger per meal. */
export function careFoodToFull(hunger: number, food: number) {
  const currentHunger = Math.max(0, Math.min(100, Number.isFinite(hunger) ? hunger : 0));
  const availableFood = Math.max(0, Math.floor(Number.isFinite(food) ? food : 0));
  return Math.min(availableFood, Math.ceil((100 - currentHunger) / 10));
}

/** Treat XP is one-fifth of the former rate; fractional Max XP rounds down. */
export function careFeedXp(quantity: number) {
  const previousRateXp = quantity * (quantity >= 20 ? 26 : quantity >= 10 ? 24 : quantity >= 5 ? 22 : 20);
  return Math.floor(previousRateXp / 5);
}

/** Max feeding uses the player's full available food; XP carries over levels. */
export function careFeedPreview(choice: CareFeedQuantity, food: number) {
  const quantity = choice === 'max' ? Math.max(0, Math.floor(food)) : choice;
  const potentialXp = careFeedXp(quantity);
  return {
    quantity, xp: potentialXp, potentialXp,
    bonusXp: Math.max(0, potentialXp - quantity * 4),
    potentialBonusXp: potentialXp - quantity * 4,
    capped: false,
  };
}
