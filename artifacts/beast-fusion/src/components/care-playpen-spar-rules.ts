export const MIN_TARGET_GOAL = 12;
export const MAX_TARGET_GOAL = 20;
export const MIN_SIMULTANEOUS_TARGETS = 2;
export const MAX_SIMULTANEOUS_TARGETS = 5;

export function getSparWaveTargetCount(randomValue = Math.random()) {
  const value = Math.min(0.999999, Math.max(0, randomValue));
  return MIN_SIMULTANEOUS_TARGETS
    + Math.floor(value * (MAX_SIMULTANEOUS_TARGETS - MIN_SIMULTANEOUS_TARGETS + 1));
}

export function calculateSparBonusTaps(hits: number, targetGoal: number, misses: number) {
  const earnedBonusTargets = Math.max(0, hits - targetGoal);
  return Math.max(0, earnedBonusTargets - misses);
}
