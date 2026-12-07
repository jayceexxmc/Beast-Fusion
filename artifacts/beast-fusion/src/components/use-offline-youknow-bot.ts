import { useEffect } from 'react';
import type { MiniState } from '@workspace/game-engines';

export function youKnowBotPauseMs(revealUntil?: string, now = Date.now(), roll = Math.random()) {
  const reveal = Date.parse(revealUntil ?? '');
  const remaining = Number.isFinite(reveal) ? Math.max(0, reveal - now) : 0;
  return remaining + 100 + Math.floor(Math.max(0, Math.min(1, roll)) * 150);
}

/** One visible bot action per pause; never catch up unseen turns in the background. */
export function useOfflineYouKnowBot(
  state: MiniState | undefined, paused: boolean, play: (step: number) => Promise<void>,
) {
  useEffect(() => {
    if (paused || !state || state.game !== 'youknow' || state.results || state.current_seat == null) return;
    const actor = state.players.find(player => player.seat === state.current_seat);
    if (!actor?.is_bot) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      timer = setTimeout(() => {
        if (!document.hidden) void play(state.step);
      }, youKnowBotPauseMs(state.reveal_until));
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [state, paused, play]);
}
