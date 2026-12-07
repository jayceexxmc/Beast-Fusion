const MAX_ACCOUNT_LEVEL_COIN_REWARD = 1_000;

/** Level 1 is the starting level; each later level pays +100, capped at 1,000. */
export function accountLevelCoinReward(level: number) {
  const safeLevel = Number.isFinite(level) ? Math.floor(level) : 1;
  return Math.min(MAX_ACCOUNT_LEVEL_COIN_REWARD, Math.max(0, safeLevel - 1) * 100);
}

export function accountLevelCoinTotal(level: number) {
  const n = Math.max(1, Number.isFinite(level) ? Math.floor(level) : 1);
  const rampLevels = Math.min(10, n - 1);
  const cappedLevels = Math.max(0, n - 11);
  return 50 * rampLevels * (rampLevels + 1) + cappedLevels * MAX_ACCOUNT_LEVEL_COIN_REWARD;
}

export function accountLevelCoinsGained(from: number, to: number) {
  return Math.max(0, accountLevelCoinTotal(to) - accountLevelCoinTotal(from));
}
