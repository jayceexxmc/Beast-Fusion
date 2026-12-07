import type { TrophyWarsBoardState, TrophyWarsForm, TrophyWarsClass } from './trophy-wars-engine';

export type TrophyWarsRosterItem = {
  trophy_id: string;
  form: TrophyWarsForm;
  class: TrophyWarsClass;
};

export type TrophyWarsRosterMode = 'solo' | 'friend' | 'bot';

export function rosterFromMatch(
  state: TrophyWarsBoardState,
  matchStatus: 'solo' | 'waiting' | 'playing' | 'bot' | undefined,
  userId: string,
): { mode: TrophyWarsRosterMode; roster: TrophyWarsRosterItem[] } {
  const status = state.co_op_status ?? matchStatus ?? 'solo';
  const mode: TrophyWarsRosterMode = status === 'solo' ? 'solo' : status === 'bot' ? 'bot' : 'friend';
  const roster = state.pieces
    .filter((piece) => piece.side === 'south' && (mode === 'solo' || piece.owner_user_id === userId))
    .map((piece) => ({ trophy_id: piece.trophy_id, form: piece.form, class: piece.class }));
  return { mode, roster };
}
