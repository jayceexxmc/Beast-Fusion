import {
  projectComplexState,
  resolveComplexTurn,
  validateComplexPlan,
  type ComplexGameState,
  type ComplexPlanPlay,
} from './complex-mode-engine';
import { projectComplexMatchLog } from './complex-mode-match-log';

export function previewComplexTurn(
  input: ComplexGameState,
  userId: string,
  plan: ComplexPlanPlay[],
  options: { skipValidation?: boolean } = {},
) {
  const opponent = input.players.find((player) => player.userId !== userId);
  if (!input.players.some((player) => player.userId === userId) || !opponent) {
    throw new Error('You are not a player in this match.');
  }
  const issues = options.skipValidation ? [] : validateComplexPlan(input, userId, plan);
  if (issues.length) throw new Error(issues[0]);
  const projected = resolveComplexTurn(input, {
    [userId]: plan,
    [opponent.userId]: [],
  }, { recordHistory: false });
  const hiddenLaneOpponents = new Map(
    input.board
      .filter((card) =>
        card.ownerId !== userId
        && !card.revealed
        && card.lane
        && input.lanes.find((lane) => lane.id === card.lane)?.factor === 'hidden_lane',
      )
      .map((card) => [card.instanceId, card] as const),
  );
  const hiddenLaneIds = new Set(
    [...hiddenLaneOpponents.values()]
      .map((card) => card.lane)
      .filter((lane): lane is NonNullable<typeof lane> => lane !== null),
  );
  const initiallyProjected = hiddenLaneOpponents.size ? projectComplexState(input, userId) : null;
  if (hiddenLaneOpponents.size) {
    const mask = (card: ComplexGameState['board'][number]) => {
      const original = hiddenLaneOpponents.get(card.instanceId);
      if (!original) return card;
      const masked = {
        ...card,
        ownerId: original.ownerId,
        lane: original.lane,
        slot: original.slot,
        name: 'Unrevealed card',
        cardId: 'hidden',
        rarity: 'common' as const,
        elements: [],
        abilityId: 'hidden',
        basePower: 0,
        currentPower: 0,
        powerRolls: [],
        powerChanges: [],
        revealed: false,
        revealedTurn: null,
      };
      delete (masked as typeof masked & { appearance?: unknown }).appearance;
      delete (masked as typeof masked & { disguise?: unknown }).disguise;
      delete (masked as typeof masked & { status?: unknown }).status;
      return masked;
    };

    projected.board = projected.board.map(mask);
    projected.destroyed = projected.destroyed.map(mask);
    for (const player of projected.players) player.deck = player.deck.map(mask);
    projected.resolutionSteps = (projected.resolutionSteps ?? []).map((step) => ({
      ...step,
      board: step.board.map(mask),
      cards: step.cards.map(mask),
      events: [],
    }));
    // Predicted effects can name cards that are only revealed when the actual
    // final turn resolves. Do not expose those event strings in a preview.
    projected.events = input.events;
  }
  const effects = hiddenLaneOpponents.size ? [] : projected.events.slice(input.events.length);
  const state = projectComplexState(projected, userId, false);
  // Previewing a turn must not publish future log entries or reveal historical
  // hidden cards merely because the simulation reached the final turn.
  state.match_log = projectComplexMatchLog(input, userId);
  if (initiallyProjected) {
    state.phase = 'planning';
    state.winner_user_id = null;
    state.result = null;
    for (const laneId of hiddenLaneIds) {
      const currentOpponentPower = initiallyProjected.lane_totals[opponent.userId]?.[laneId];
      if (currentOpponentPower === undefined) delete state.lane_totals[opponent.userId]?.[laneId];
      else if (state.lane_totals[opponent.userId]) state.lane_totals[opponent.userId]![laneId] = currentOpponentPower;
      for (const step of state.resolution_steps ?? []) {
        if (currentOpponentPower === undefined) delete step.lane_totals[opponent.userId]?.[laneId];
        else if (step.lane_totals[opponent.userId]) step.lane_totals[opponent.userId]![laneId] = currentOpponentPower;
      }
    }
  }
  return { state, effects };
}
