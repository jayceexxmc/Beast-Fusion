const XP_CAP_PER_LEVEL = 5_000;
const XP_AT_LEVEL_100 = 252_450;

function normalizedXp(xp: number): number {
  return Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
}

function normalizedLevel(level: number): number {
  return Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
}

export function accountLevelRequiredXp(level: number): number {
  return Math.min(XP_CAP_PER_LEVEL, 100 + (normalizedLevel(level) - 1) * 50);
}

export function accountXpBeforeLevel(level: number): number {
  const targetLevel = normalizedLevel(level);
  if (targetLevel > 100) {
    return XP_AT_LEVEL_100 + (targetLevel - 100) * XP_CAP_PER_LEVEL;
  }
  const completedLevels = targetLevel - 1;
  return 100 * completedLevels + 25 * completedLevels * (completedLevels - 1);
}

export function accountLevelForXp(totalXp: number): number {
  const xp = normalizedXp(totalXp);
  if (xp >= XP_AT_LEVEL_100) {
    return 100 + Math.floor((xp - XP_AT_LEVEL_100) / XP_CAP_PER_LEVEL);
  }

  let level = 1;
  let remainingXp = xp;
  while (remainingXp >= accountLevelRequiredXp(level)) {
    remainingXp -= accountLevelRequiredXp(level);
    level += 1;
  }
  return level;
}

export function accountXpToNext(totalXp: number): number {
  const xp = normalizedXp(totalXp);
  const level = accountLevelForXp(xp);
  return accountLevelRequiredXp(level) - (xp - accountXpBeforeLevel(level));
}

export function accountLevelProgress(totalXp: number): number {
  const xp = normalizedXp(totalXp);
  const level = accountLevelForXp(xp);
  const requiredXp = accountLevelRequiredXp(level);
  const earnedInLevel = xp - accountXpBeforeLevel(level);
  return Math.min(100, Math.max(0, (earnedInLevel / requiredXp) * 100));
}
