import { useEffect, useRef, useState } from 'react';

export const COMPLEX_TURN_ANNOUNCEMENT_MS = 1200;

type TurnKey = { matchId: string; turn: number };
type Props = {
  matchId?: string;
  turn?: number;
  phase?: string;
  resolving: boolean;
  skipFx: boolean;
};

/** Announce the next planning turn, never the turn whose effects are playing. */
export function ComplexTurnAnnouncement({ matchId, turn, phase, resolving, skipFx }: Props) {
  const previous = useRef<TurnKey | null>(null);
  const [announcement, setAnnouncement] = useState<TurnKey | null>(null);

  useEffect(() => {
    if (!matchId || turn === undefined) {
      previous.current = null;
      setAnnouncement(null);
      return;
    }
    const last = previous.current;
    if (!last || last.matchId !== matchId) {
      previous.current = { matchId, turn };
      setAnnouncement(null);
      return;
    }
    if (resolving) {
      // Preserve the last planning turn so the next turn can be announced
      // after the complete reveal/effect sequence, rather than during it.
      setAnnouncement(null);
      return;
    }
    previous.current = { matchId, turn };
    if (phase !== 'planning' || skipFx || turn <= last.turn) {
      setAnnouncement(null);
      return;
    }
    const next = { matchId, turn };
    setAnnouncement(next);
    const timer = window.setTimeout(() => {
      setAnnouncement(current => current === next ? null : current);
    }, COMPLEX_TURN_ANNOUNCEMENT_MS);
    return () => window.clearTimeout(timer);
  }, [matchId, turn, phase, resolving, skipFx]);

  // Hide synchronously as soon as resolution begins, even before effect
  // cleanup runs or a delayed expiry timer gets a chance to execute.
  if (resolving || skipFx || phase !== 'planning'
    || announcement?.matchId !== matchId || announcement?.turn !== turn) return null;

  return <div className="complex-turn-announcement"
    style={{ animationDuration: `${COMPLEX_TURN_ANNOUNCEMENT_MS}ms` }}
    key={`${matchId}-${turn}`} aria-live="polite" aria-atomic="true"
    data-testid="complex-turn-announcement">Turn {turn}</div>;
}
