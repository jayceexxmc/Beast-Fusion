export type ResolutionPlaybackStep = {
  kind: 'stage' | 'play' | 'move' | 'turn_end';
  power_changes: readonly unknown[];
};

export function summarizeFinalTurnPowerChanges(
  steps: readonly { power_changes: readonly { instanceId: string; amount: number }[] }[],
) {
  const totals = new Map<string, number>();
  for (const step of steps) {
    for (const change of step.power_changes) {
      totals.set(change.instanceId, (totals.get(change.instanceId) ?? 0) + change.amount);
    }
  }
  for (const [instanceId, amount] of totals) {
    if (amount === 0) totals.delete(instanceId);
  }
  return totals;
}

export const COMPLEX_CARD_FX_EXTRA_HOLD_MS = 1500;

/** Keep normal reveal pacing unless the persistent Skip FX preference is enabled. */
export function complexResolutionStepDelayMs({
  index,
  stepCount,
  step,
  hasCardFxReveal,
  skipAllFx = false,
}: {
  index: number;
  stepCount: number;
  step?: ResolutionPlaybackStep;
  hasCardFxReveal: boolean;
  skipAllFx?: boolean;
}) {
  if (skipAllFx) return 0;

  const normalDelay = index < 0
    ? 600
    : index >= stepCount
      ? 450
      : step?.kind === 'stage'
        ? 1200
        : step?.kind === 'turn_end'
          ? 1800
          : step?.power_changes.length
            ? 2550
            : 1250;
  return normalDelay + (hasCardFxReveal ? COMPLEX_CARD_FX_EXTRA_HOLD_MS : 0);
}
