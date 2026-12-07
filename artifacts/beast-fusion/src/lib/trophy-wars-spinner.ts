import type { TrophyWarsOutcome } from './trophy-wars-engine';

export type TrophyWarsSpinnerAttackPresentation = {
  outcome: TrophyWarsOutcome;
  targetOutcome?: TrophyWarsOutcome;
  special?: 'explosion';
};

export function trophyWarsSpinnerPairedOutcomes(
  presentation: TrophyWarsSpinnerAttackPresentation,
  defenderBelongsToCurrentPlayer: boolean,
): { attackOutcome: TrophyWarsOutcome; defenseOutcome: TrophyWarsOutcome } | null {
  if (!defenderBelongsToCurrentPlayer || presentation.special || !presentation.targetOutcome) return null;
  return {
    attackOutcome: presentation.outcome,
    defenseOutcome: presentation.targetOutcome,
  };
}

export function trophyWarsSpinnerAttackPresentation(
  attackerOutcome: string | null | undefined,
  targetOutcome: string | null | undefined,
): TrophyWarsSpinnerAttackPresentation | null {
  if (attackerOutcome === 'explosion' || targetOutcome === 'explosion') {
    return { outcome: 'hit', special: 'explosion' };
  }
  const outcomes: TrophyWarsOutcome[] = ['hit', 'miss', 'protect', 'counter'];
  if (!outcomes.includes(attackerOutcome as TrophyWarsOutcome)) return null;
  return {
    outcome: attackerOutcome as TrophyWarsOutcome,
    ...(outcomes.includes(targetOutcome as TrophyWarsOutcome)
      ? { targetOutcome: targetOutcome as TrophyWarsOutcome }
      : {}),
  };
}

function normalizeDegrees(degrees: number) {
  return ((degrees % 360) + 360) % 360;
}

export function trophyWarsSpinnerLandingRotation(
  startDegrees: number,
  resultMiddlePercent: number,
  fullTurns = 4,
) {
  const targetDegrees = normalizeDegrees(-resultMiddlePercent * 3.6);
  const currentDegrees = normalizeDegrees(startDegrees);
  const alignmentDegrees = normalizeDegrees(targetDegrees - currentDegrees);
  return startDegrees + fullTurns * 360 + alignmentDegrees;
}
