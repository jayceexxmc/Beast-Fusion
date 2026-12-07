const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function wholeNonnegative(value: number): bigint | null {
  if (!Number.isFinite(value) || !Number.isSafeInteger(value)) return null;
  return BigInt(Math.max(0, value));
}

function cumulativePillCost(level: bigint): bigint {
  const bands = level / 100n;
  const remaining = level % 100n;
  return 50n * bands * (bands + 1n) + remaining * (bands + 1n);
}

function pillCostBigInt(currentLevel: bigint, levelsToClaim: bigint): bigint {
  return cumulativePillCost(currentLevel + levelsToClaim) - cumulativePillCost(currentLevel);
}

export function petPillCostForLevels(currentLevel: number, levelsToClaim: number): number {
  const level = wholeNonnegative(currentLevel);
  const quantity = wholeNonnegative(levelsToClaim);
  if (level == null || quantity == null) return Number.POSITIVE_INFINITY;
  const cost = pillCostBigInt(level, quantity);
  return cost > MAX_SAFE ? Number.POSITIVE_INFINITY : Number(cost);
}

export function petPillMaxLevelsAffordable(currentLevel: number, availablePills: number): number {
  const level = wholeNonnegative(currentLevel);
  const available = wholeNonnegative(availablePills);
  if (level == null || available == null || available === 0n) return 0;

  let low = 0n;
  let high = available;
  while (low < high) {
    const middle = (low + high + 1n) / 2n;
    if (pillCostBigInt(level, middle) <= available) low = middle;
    else high = middle - 1n;
  }
  return Number(low);
}
