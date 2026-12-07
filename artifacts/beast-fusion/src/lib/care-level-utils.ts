import type { CareEvent, CareProgress } from '@/lib/care-db';

const PET_LEVEL_XP_INCREASE = 80;

export function careHasMultipleReadyLevels(progress: CareProgress | null | undefined) {
  if (!progress || !Number.isFinite(progress.xp) || !Number.isFinite(progress.needed) || progress.needed <= 0) return false;
  const remainingXp = progress.xp - progress.needed;
  return remainingXp >= progress.needed + PET_LEVEL_XP_INCREASE;
}

export function careLevelClaimMessage(event: CareEvent) {
  const levelsClaimed = Math.max(1, Math.trunc(event.levels_claimed ?? 1));
  const levelBefore = Math.max(0, Math.trunc(event.level_before ?? 0));
  const levelAfter = Math.max(levelBefore + levelsClaimed, Math.trunc(event.level_after ?? levelBefore + levelsClaimed));
  const levelsText = levelsClaimed === 1
    ? String(levelAfter)
    : `${levelBefore + 1}–${levelAfter}`;
  const moreReady = event.more_levels_ready ? ' More levels are ready; claim one or collect all.' : '';
  return `Claimed ${levelsClaimed} pet level${levelsClaimed === 1 ? '' : 's'} (${levelsText}).${moreReady}`;
}
