import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMPLEX_CARD_FX_EXTRA_HOLD_MS,
  complexResolutionStepDelayMs,
  summarizeFinalTurnPowerChanges,
} from './resolution-playback';
import { skipComplexMatchAnimations } from './skip-complex-match-animations';

test('card rarity FX hold a revealed card 1.5 seconds longer', () => {
  const step = { kind: 'play' as const, power_changes: [] };
  assert.equal(
    complexResolutionStepDelayMs({ index: 1, stepCount: 3, step, hasCardFxReveal: true })
      - complexResolutionStepDelayMs({ index: 1, stepCount: 3, step, hasCardFxReveal: false }),
    COMPLEX_CARD_FX_EXTRA_HOLD_MS,
  );
});

test('resolution playback keeps the normal pace unless Skip FX is enabled', () => {
  const step = { kind: 'play' as const, power_changes: [{ amount: 2 }] };
  assert.equal(
    complexResolutionStepDelayMs({ index: 1, stepCount: 3, step, hasCardFxReveal: false }),
    2550,
  );
});

test('the card FX hold is only added when a reveal has card effects to show', () => {
  const step = { kind: 'move' as const, power_changes: [] };
  const withoutCardFx = complexResolutionStepDelayMs({
    index: 1, stepCount: 3, step, hasCardFxReveal: false,
  });
  const withCardFx = complexResolutionStepDelayMs({
    index: 1, stepCount: 3, step, hasCardFxReveal: true,
  });
  assert.equal(withCardFx - withoutCardFx, 1500);
});

test('Skip FX removes all resolution playback delays, including card-effect holds', () => {
  assert.equal(complexResolutionStepDelayMs({
    index: 1,
    stepCount: 4,
    step: { kind: 'turn_end', power_changes: [{ amount: -2 }] },
    hasCardFxReveal: true,
    skipAllFx: true,
  }), 0);
});

test('final-board Power deltas aggregate the last turn and omit net-zero changes', () => {
  const totals = summarizeFinalTurnPowerChanges([
    { power_changes: [{ instanceId: 'gained', amount: 4 }, { instanceId: 'balanced', amount: 2 }] },
    { power_changes: [{ instanceId: 'gained', amount: -1 }, { instanceId: 'balanced', amount: -2 }, { instanceId: 'lost', amount: -3 }] },
  ]);
  assert.deepEqual([...totals], [['gained', 3], ['lost', -3]]);
});

test('turning Skip FX on cancels active reveal and resolution timers and exits playback immediately', () => {
  const revealTimers = new Set([11, 12]);
  const resolutionTimer = { current: 13 as number | null };
  const cleared: number[] = [];
  const events: string[] = [];

  skipComplexMatchAnimations({
    revealTimers,
    resolutionTimer,
    clearTimeout: (timer) => cleared.push(timer),
    clearRevealEffects: () => events.push('reveals-cleared'),
    clearResolutionPlayback: () => events.push('playback-finished'),
  });

  assert.deepEqual(cleared, [11, 12, 13]);
  assert.equal(revealTimers.size, 0);
  assert.equal(resolutionTimer.current, null);
  assert.deepEqual(events, ['reveals-cleared', 'playback-finished']);
});
