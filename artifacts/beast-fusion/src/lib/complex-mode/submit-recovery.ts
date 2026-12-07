type MatchSubmitSnapshot = {
  match: { id: string; status: string; version: number } | null;
  state: { phase: string; turn: number; self: { locked: boolean } } | null;
  roguelite?: {
    rpSummary?: unknown | null;
    rpSummaryError?: boolean;
  } | null;
};

export function submittedTurnIsVisible(
  before: MatchSubmitSnapshot | null | undefined,
  latest: MatchSubmitSnapshot | null | undefined,
): boolean {
  if (!before?.match || !before.state || !latest?.match || !latest.state) return false;
  if (before.match.id !== latest.match.id || latest.match.version <= before.match.version) return false;

  const turnAdvanced = latest.state.turn > before.state.turn;
  const planLocked = latest.match.status === 'planning' && latest.state.self.locked;
  const matchCompleted = latest.match.status === 'complete' && latest.state.phase === 'complete';

  if (!turnAdvanced && !planLocked && !matchCompleted) return false;
  if (matchCompleted && latest.roguelite
    && (!latest.roguelite.rpSummary || latest.roguelite.rpSummaryError)) return false;

  return true;
}
