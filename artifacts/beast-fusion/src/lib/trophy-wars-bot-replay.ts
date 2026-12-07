import type {
  TrophyWarsBoardState,
  TrophyWarsBotAttackEvent,
  TrophyWarsForestBear,
  TrophyWarsPiece,
} from './trophy-wars-engine';

export type TrophyWarsBotReplayAttack = {
  event: TrophyWarsBotAttackEvent;
  attacker: TrophyWarsPiece;
  defender: TrophyWarsPiece | null;
  forestBear: TrophyWarsForestBear | null;
};

export function trophyWarsBotMovedPieces(
  previousState: TrophyWarsBoardState,
  currentState: TrophyWarsBoardState,
  mySide: 'north' | 'south' = 'south',
): boolean {
  const previousNodes = new Map(previousState.pieces.map((piece) => [piece.id, piece.node_id]));
  return currentState.pieces.some((piece) => {
    const controlledByBot = piece.side !== mySide || (
      currentState.co_op_status === 'bot'
      && Boolean(piece.owner_user_id)
      && (piece.owner_user_id === currentState.co_op_bot_user_id
        || piece.owner_user_id === currentState.co_op_left_user_id)
    );
    return controlledByBot
      && previousNodes.has(piece.id)
      && previousNodes.get(piece.id) !== piece.node_id
      && piece.node_id !== null
      && piece.hp > 0;
  });
}

export function trophyWarsBotReplayAttacks(
  state: TrophyWarsBoardState,
): TrophyWarsBotReplayAttack[] {
  return (state.bot_attack_events ?? []).flatMap((event) => {
    const attacker = state.pieces.find((piece) => piece.id === event.attacker_id);
    if (!attacker) return [];
    const defender = event.target_id && event.target_id !== 'forest_bear'
      ? state.pieces.find((piece) => piece.id === event.target_id) ?? null
      : null;
    const forestBear = event.target_id === 'forest_bear' ? state.forest_bear ?? null : null;
    return [{ event, attacker, defender, forestBear }];
  });
}

export function trophyWarsPlayerSpinnerAttacks(
  attacks: readonly TrophyWarsBotReplayAttack[],
  currentUserId: string | null | undefined,
  coOpMatch: boolean,
): TrophyWarsBotReplayAttack[] {
  return attacks.filter(({ attacker }) => attacker.side === 'south'
    && (!coOpMatch || Boolean(currentUserId && attacker.owner_user_id === currentUserId)));
}

export function trophyWarsVisibleSpinnerAttacks(
  attacks: readonly TrophyWarsBotReplayAttack[],
  currentUserId: string | null | undefined,
  coOpMatch: boolean,
  mySide: 'north' | 'south' = 'south',
): TrophyWarsBotReplayAttack[] {
  return attacks.filter(({ event, attacker, defender }) => {
    const ownedByCurrentPlayer = (piece: TrophyWarsPiece | null | undefined) => Boolean(piece
      && piece.side === mySide
      && (!coOpMatch || Boolean(currentUserId && piece.owner_user_id === currentUserId)));

    if (ownedByCurrentPlayer(attacker)) return true;
    if (event.kind === 'base_attack') return event.base_side === mySide;
    return attacker.side !== mySide && ownedByCurrentPlayer(defender);
  });
}

export function trophyWarsFinalDefeatSpinnerAttack(
  attacks: readonly TrophyWarsBotReplayAttack[],
  winner: 'north' | 'south' | null | undefined,
  mySide: 'north' | 'south' = 'south',
): TrophyWarsBotReplayAttack[] {
  if (winner !== (mySide === 'south' ? 'north' : 'south')) return [];
  for (let index = attacks.length - 1; index >= 0; index -= 1) {
    const attack = attacks[index];
    const affectsPlayer = attack.event.kind === 'base_attack'
      ? attack.event.base_side === mySide && attack.event.attacker_outcome === 'hit'
      : attack.defender?.side === mySide
        && (attack.event.target_knocked_out || attack.defender.hp <= 0);
    if (attack.attacker.side !== mySide && affectsPlayer) return [attack];
  }
  return [];
}
