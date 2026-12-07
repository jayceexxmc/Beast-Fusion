export function skipComplexMatchAnimations({
  revealTimers,
  resolutionTimer,
  clearTimeout,
  clearRevealEffects,
  clearResolutionPlayback,
}: {
  revealTimers: Set<number>;
  resolutionTimer: { current: number | null };
  clearTimeout: (timer: number) => void;
  clearRevealEffects: () => void;
  clearResolutionPlayback: () => void;
}) {
  for (const timer of revealTimers) clearTimeout(timer);
  revealTimers.clear();
  if (resolutionTimer.current !== null) clearTimeout(resolutionTimer.current);
  resolutionTimer.current = null;
  clearRevealEffects();
  clearResolutionPlayback();
}
