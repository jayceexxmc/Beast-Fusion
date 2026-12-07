export function CareRewardBonus({ level, spar = false }: { level: number; spar?: boolean }) {
  const bonus = Math.max(1, Math.floor(level));
  return <div className="care-reward-bonus" data-testid="text-care-reward-bonus">
    <strong>Level {bonus} bonus: +{bonus}% reward amounts</strong>
    <span>+1% per pet level. Whole-number rewards round down; chances stay the same. Pet XP carries over level thresholds, and ready levels can be claimed one at a time or all at once.
      {spar && ' Only wins are boosted; losses stay the same.'}</span>
  </div>;
}
