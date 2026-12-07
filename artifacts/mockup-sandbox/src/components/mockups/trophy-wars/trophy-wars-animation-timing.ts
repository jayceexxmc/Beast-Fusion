export function trophyWarsAnimationTiming(reducedMotion: boolean) {
  return reducedMotion
    ? {
      botMoveMs: 140,
      botDeployMs: 120,
      botDeployStaggerMs: 70,
      botAttackFeedbackGapMs: 100,
      botAttackFeedbackDurationMs: 140,
      exploderRevealMs: 160,
    }
    : {
      botMoveMs: 6000,
      botDeployMs: 2600,
      botDeployStaggerMs: 2700,
      botAttackFeedbackGapMs: 1150,
      botAttackFeedbackDurationMs: 950,
      exploderRevealMs: 2000,
    };
}
