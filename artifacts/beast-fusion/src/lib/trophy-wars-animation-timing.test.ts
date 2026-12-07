import assert from 'node:assert/strict';
import test from 'node:test';
import { trophyWarsAnimationTiming } from './trophy-wars-animation-timing';

test('full battle timing preserves the established movement and reveal sequence', () => {
  assert.deepEqual(trophyWarsAnimationTiming(false), {
    botMoveMs: 6000,
    botDeployMs: 2600,
    botDeployStaggerMs: 2700,
    botAttackFeedbackGapMs: 1150,
    botAttackFeedbackDurationMs: 950,
    exploderRevealMs: 2000,
  });
});

test('reduced motion keeps battle feedback brief instead of waiting on full animation timers', () => {
  const timing = trophyWarsAnimationTiming(true);
  assert.ok(timing.botMoveMs <= 150);
  assert.ok(timing.botDeployMs <= 150);
  assert.ok(timing.botAttackFeedbackGapMs <= 100);
  assert.ok(timing.exploderRevealMs <= 200);
});
