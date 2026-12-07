import {
  actionsAvailable,
  commanderGrantsCurrentTurnAction,
  getEcoBuilderChoiceFactors,
  getComplexNullifierTargets,
  validateComplexPlan,
  type ComplexCard,
  type ComplexGameState,
  type ComplexLaneId,
  type ComplexPlanPlay,
} from './complex-mode-engine';

export const COMPLEX_BOT_USER_ID = '00000000-0000-4000-8000-000000000001';

const rarityLane: Record<string, string> = {
  uncommon_zone: 'uncommon',
  rare_realm: 'rare',
  epic_citadel: 'epic',
  legendary_spire: 'legendary',
  mythic_sanctuary: 'mythical',
};

function tieBreak(seed: number, text: string) {
  let value = seed >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    value = Math.imul(value ^ text.charCodeAt(index), 16777619) >>> 0;
  }
  return (value % 10_000) / 10_000;
}

const laneOrder: readonly ComplexLaneId[] = ['left', 'middle', 'right'];
const executionTierBonus: Partial<Record<ComplexCard['rarity'], number>> = {
  common: 1,
  uncommon: 2,
  rare: 3,
  epic: 4,
  legendary: 5,
  mythical: 6,
};

function botActionLimit(state: ComplexGameState, planned: readonly ComplexPlanPlay[]) {
  const bot = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;
  const commanderPlanned = planned.some((play) => {
    const card = bot.deck.find((item) => item.instanceId === play.instance_id);
    return commanderGrantsCurrentTurnAction(card);
  });
  return actionsAvailable(
    state.turn,
    commanderPlanned,
    (state.bonusActionsByPlayer?.[COMPLEX_BOT_USER_ID] ?? 0)
      + (state.turnActionBonusesByPlayer?.[COMPLEX_BOT_USER_ID]?.[state.turn] ?? 0),
    state.actionPenaltiesByPlayer?.[COMPLEX_BOT_USER_ID] ?? 0,
    state.roguelite?.boss && COMPLEX_BOT_USER_ID !== state.roguelite.playerUserId ? 2 : undefined,
  );
}

function pendingExecutionSources(state: ComplexGameState, planned: readonly ComplexPlanPlay[]) {
  const bot = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;
  const pending = state.board.filter((card) =>
    card.ownerId === COMPLEX_BOT_USER_ID
    && card.abilityId === 'execution'
    && !card.executionTargetInstanceId
    && !card.destroyed
    && !card.staged
    && card.abilityActive
    && card.lane
    && state.lanes.find((lane) => lane.id === card.lane)?.factor !== 'no_abilities',
  );
  for (const play of planned) {
    if ((play.action ?? 'play') !== 'play') continue;
    const card = bot.deck.find((item) => item.instanceId === play.instance_id);
    if (!card) continue;
    if (pending.length) pending.length = 0;
    if (card.abilityId === 'execution') pending.push(card as ComplexCard);
  }
  return pending;
}

function executionTargetValue(state: ComplexGameState, card: ComplexCard, planned: readonly ComplexPlanPlay[]) {
  const sources = pendingExecutionSources(state, planned);
  if (!sources.length) return 0;
  const tierBonus = executionTierBonus[card.rarity] ?? 0;
  if (!tierBonus) return -2.5 * sources.length;
  const sourceMultiplier = sources.reduce((total, source) => total + (source.rarity === 'mythical' ? 2 : 1), 0);
  return tierBonus * sourceMultiplier * 0.65;
}

function executionSetupValue(
  state: ComplexGameState,
  card: ComplexCard,
  hand: readonly ComplexCard[],
  planned: readonly ComplexPlanPlay[],
  actionLimit: number,
  laneId: ComplexLaneId,
) {
  if (card.abilityId !== 'execution'
    || state.lanes.find((lane) => lane.id === laneId)?.factor === 'no_abilities') return 0;
  const unplannedCards = hand.filter((candidate) =>
    candidate.instanceId !== card.instanceId
    && !planned.some((play) => play.instance_id === candidate.instanceId),
  );
  const bestNextTierBonus = unplannedCards.reduce(
    (best, candidate) => Math.max(best, executionTierBonus[candidate.rarity] ?? 0),
    0,
  );
  const sourceMultiplier = card.rarity === 'mythical' ? 2 : 1;
  const immediateFollowUp = planned.length + 1 < actionLimit;
  if (bestNextTierBonus > 0 && immediateFollowUp) {
    return bestNextTierBonus * sourceMultiplier * 0.75;
  }
  // An unassigned Execution can still target a card played on a later turn.
  const bot = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;
  return bot.drawPile.length ? 0.35 * sourceMultiplier : 0;
}

function canVoreAffect(state: ComplexGameState, target: ComplexCard) {
  if (target.destroyed || target.staged || target.submergedUntilTurn === state.turn
    || target.status === 'frozen' || target.protected || target.immune
    || target.lane && state.lanes.find((lane) => lane.id === target.lane)?.factor === 'vault'
    || target.abilityId === 'immune' && target.abilityActive
    || target.abilityId === 'thanatosis' && target.abilityActive
    || target.abilityId === 'phase' && target.rarity === 'mythical'
    || target.abilityId === 'reclaim' && target.abilityActive
    || target.abilityId === 'regenerate' && target.abilityActive && !target.regenerated
    || target.abilityId === 'play_dead' && target.abilityActive && !target.playDeadUsed
    || target.abilityId === 'escape_artist' && target.abilityActive
    || target.possessionPhasmos
    || target.ownerId === COMPLEX_BOT_USER_ID && target.abilityId === 'berserk' && target.abilityActive) {
    return false;
  }
  return true;
}

function voreValue(state: ComplexGameState, laneId: ComplexLaneId) {
  const allies = state.board.filter((target) =>
    target.lane === laneId && target.ownerId === COMPLEX_BOT_USER_ID && canVoreAffect(state, target),
  );
  if (!allies.length) return -8;
  return allies.reduce((total, target) =>
    total + target.currentPower * 0.8 - 1.25 - Math.max(0, target.currentPower) * 0.3,
  0);
}

function latestResurrectTarget(state: ComplexGameState) {
  return [...state.destroyed].reverse().find((target) =>
    target.ownerId === COMPLEX_BOT_USER_ID
    && target.destroyed
    && (target.destroyedTurn ?? state.roguelite?.destroyedTurnByInstance?.[target.instanceId]) === state.turn - 1,
  );
}

function hasResurrectSpace(state: ComplexGameState, laneId: ComplexLaneId) {
  const lane = state.lanes.find((item) => item.id === laneId);
  if (!lane) return false;
  const occupied = new Set(state.board
    .filter((card) => !card.destroyed && card.lane === laneId && card.ownerId === COMPLEX_BOT_USER_ID)
    .map((card) => card.slot)
    .filter((slot): slot is number => Number.isInteger(slot)));
  const baseCapacity = lane.slotsByPlayer[COMPLEX_BOT_USER_ID] ?? 4;
  const capacity = state.roguelite?.playerUserId === COMPLEX_BOT_USER_ID
    && state.roguelite.playerRelics.some((relic) => relic.id === 'cramped_battlefield')
    ? Math.min(4, baseCapacity)
    : baseCapacity;
  if (lane.factor === 'one_card_only') return false;
  return capacity - occupied.size >= 2;
}

function hasDestinationSpace(state: ComplexGameState, laneId: ComplexLaneId, ownerId: string, usedSlots: ReadonlySet<number>) {
  const lane = state.lanes.find((item) => item.id === laneId);
  if (!lane || lane.factor === 'one_card_only' && usedSlots.size > 0) return false;
  let capacity = lane.slotsByPlayer[ownerId] ?? 4;
  const rogue = state.roguelite;
  if (rogue && ownerId === rogue.playerUserId
    && rogue.playerRelics.some((relic) => relic.id === 'cramped_battlefield')) capacity = Math.min(4, capacity);
  if (rogue && ownerId !== rogue.playerUserId
    && rogue.botRelics?.some((relic) => relic.id === 'cramped_battlefield')) capacity = Math.min(4, capacity);
  return usedSlots.size < capacity;
}

function shoveCanMove(state: ComplexGameState, card: ComplexCard, origin: ComplexLaneId, destination: ComplexLaneId) {
  if (card.status === 'frozen' || card.abilityId === 'heavy'
    || state.turn < (card.moveLockedUntilTurn ?? 0)
    || card.abilityId === 'puff_away' && state.turn < (card.puffAwayAvailableTurn ?? Number.MAX_SAFE_INTEGER)
    || card.abilityId === 'big_step' && state.turn < (card.bigStepAvailableTurn ?? Number.MAX_SAFE_INTEGER)
    || card.abilityId === 'wind_slicer' && (card.windSlicerMoveCount ?? 0) >= 2
    || state.turn > 3 && [origin, destination].some((laneId) =>
      state.lanes.find((lane) => lane.id === laneId)?.factor === 'frozen_wasteland')) return false;
  const laneHasEnemySentry = (laneId: ComplexLaneId) => state.board.some((other) =>
    other.ownerId !== card.ownerId && other.lane === laneId && !other.destroyed && !other.staged
    && other.abilityActive && other.abilityId === 'sentry',
  );
  if (laneHasEnemySentry(origin) || laneHasEnemySentry(destination)) return false;
  if (card.abilityId === 'dive' && !state.board.some((other) =>
    other !== card && !other.destroyed && other.lane === destination && other.elements.includes('Water'),
  )) return false;
  return true;
}

function shoveMoveCount(state: ComplexGameState, card: ComplexCard, origin: ComplexLaneId, slot: number) {
  const originIndex = laneOrder.indexOf(origin);
  const destination = laneOrder[originIndex + 1];
  if (!destination) return { total: 0, enemies: 0 };
  const targets = state.board.filter((target) =>
    !target.destroyed && !target.staged && target.lane === origin,
  ).map((target) => ({ card: target, slot: target.slot ?? 0 }));
  targets.push({ card, slot });
  targets.sort((left, right) =>
    left.card.ownerId.localeCompare(right.card.ownerId) || left.slot - right.slot,
  );
  const usedByOwner = new Map<string, Set<number>>();
  for (const target of state.board.filter((item) =>
    !item.destroyed && !item.staged && item.lane === destination && Number.isInteger(item.slot),
  )) {
    const used = usedByOwner.get(target.ownerId) ?? new Set<number>();
    used.add(target.slot!);
    usedByOwner.set(target.ownerId, used);
  }
  let total = 0;
  let enemies = 0;
  for (const target of targets) {
    const used = usedByOwner.get(target.card.ownerId) ?? new Set<number>();
    usedByOwner.set(target.card.ownerId, used);
    if (!shoveCanMove(state, target.card, origin, destination)
      || !hasDestinationSpace(state, destination, target.card.ownerId, used)) continue;
    const capacity = state.lanes.find((lane) => lane.id === destination)!.slotsByPlayer[target.card.ownerId] ?? 4;
    const nextSlot = Array.from({ length: capacity }, (_, index) => index).find((index) => !used.has(index));
    if (nextSlot === undefined) continue;
    used.add(nextSlot);
    total += 1;
    if (target.card.ownerId !== COMPLEX_BOT_USER_ID) enemies += 1;
  }
  return { total, enemies };
}

function projectStateAfterPlannedPlays(
  state: ComplexGameState,
  planned: readonly ComplexPlanPlay[],
): ComplexGameState {
  if (!planned.length) return state;
  const projected = JSON.parse(JSON.stringify(state)) as ComplexGameState;
  const bot = projected.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;

  for (const play of planned) {
    const card = bot.deck.find((item) => item.instanceId === play.instance_id);
    if (!card) continue;
    if ((play.action ?? 'play') === 'move') {
      const boardCard = projected.board.find((item) => item.instanceId === play.instance_id);
      if (boardCard) {
        boardCard.lane = play.lane;
        boardCard.slot = play.slot;
      }
      continue;
    }

    projected.board = projected.board.filter((item) => item.instanceId !== card.instanceId);
    card.destroyed = false;
    card.lane = play.lane;
    card.slot = play.slot;
    card.staged = false;
    card.revealed = projected.lanes.find((lane) => lane.id === play.lane)?.factor !== 'hidden_lane'
      && card.abilityId !== 'batesian_mimicry';
    card.abilityTriggered = true;
    projected.board.push(card);

    const lane = projected.lanes.find((item) => item.id === play.lane);
    if (!card.revealed || !card.abilityActive || lane?.factor === 'no_abilities') continue;

    if (card.abilityId === 'vore') {
      let absorbedPower = 0;
      for (const target of projected.board) {
        if (target === card || target.destroyed || target.staged || target.lane !== play.lane
          || target.ownerId !== COMPLEX_BOT_USER_ID
          || !canVoreAffect(projected, target)) continue;
        absorbedPower += target.currentPower;
        target.destroyed = true;
        target.abilityActive = false;
        target.destroyedTurn = projected.turn;
        if (!projected.destroyed.some((item) => item.instanceId === target.instanceId)) {
          projected.destroyed.push(target);
        }
      }
      if (absorbedPower) card.currentPower += absorbedPower;
      continue;
    }

    if (card.abilityId === 'resurrect') {
      const target = latestResurrectTarget(projected);
      if (!target) continue;
      const occupied = new Set(projected.board
        .filter((item) => !item.destroyed && item.ownerId === COMPLEX_BOT_USER_ID && item.lane === play.lane)
        .map((item) => item.slot)
        .filter((slot): slot is number => Number.isInteger(slot)));
      const baseCapacity = lane?.slotsByPlayer[COMPLEX_BOT_USER_ID] ?? 4;
      const capacity = projected.roguelite?.playerUserId === COMPLEX_BOT_USER_ID
        && projected.roguelite.playerRelics.some((relic) => relic.id === 'cramped_battlefield')
        ? Math.min(4, baseCapacity)
        : baseCapacity;
      const slot = lane?.factor === 'one_card_only' && occupied.size
        ? undefined
        : Array.from({ length: capacity }, (_, index) => index).find((index) => !occupied.has(index));
      if (slot === undefined) continue;
      target.destroyed = false;
      target.destroyedTurn = undefined;
      target.abilityActive = true;
      target.abilityTriggered = true;
      target.staged = false;
      target.lane = play.lane;
      target.slot = slot;
      target.revealed = true;
      if (!projected.board.some((item) => item.instanceId === target.instanceId)) projected.board.push(target);
      projected.destroyed = projected.destroyed.filter((item) => item.instanceId !== target.instanceId);
      continue;
    }

    if (card.abilityId === 'shove') {
      const destination = laneOrder[laneOrder.indexOf(play.lane) + 1];
      if (!destination) continue;
      const targets = projected.board
        .filter((item) => !item.destroyed && !item.staged && item.lane === play.lane)
        .sort((left, right) => left.ownerId.localeCompare(right.ownerId) || (left.slot ?? 0) - (right.slot ?? 0));
      const usedByOwner = new Map<string, Set<number>>();
      for (const target of projected.board.filter((item) =>
        !item.destroyed && !item.staged && item.lane === destination && Number.isInteger(item.slot),
      )) {
        const used = usedByOwner.get(target.ownerId) ?? new Set<number>();
        used.add(target.slot!);
        usedByOwner.set(target.ownerId, used);
      }
      let movedCount = 0;
      for (const target of targets) {
        const used = usedByOwner.get(target.ownerId) ?? new Set<number>();
        usedByOwner.set(target.ownerId, used);
        if (!shoveCanMove(projected, target, play.lane, destination)
          || !hasDestinationSpace(projected, destination, target.ownerId, used)) continue;
        const capacity = projected.lanes.find((item) => item.id === destination)!
          .slotsByPlayer[target.ownerId] ?? 4;
        const nextSlot = Array.from({ length: capacity }, (_, index) => index).find((index) => !used.has(index));
        if (nextSlot === undefined) continue;
        used.add(nextSlot);
        target.lane = destination;
        target.slot = nextSlot;
        movedCount += 1;
      }
      if (!card.destroyed && movedCount) {
        card.currentPower += movedCount * (card.rarity === 'mythical' ? 2 : 1);
      }
    }
  }

  return projected;
}

function abilityPlacementScore(
  state: ComplexGameState,
  card: ComplexCard,
  laneId: ComplexLaneId,
  slot: number,
  hand: readonly ComplexCard[],
  planned: readonly ComplexPlanPlay[],
  actionLimit: number,
) {
  const lane = state.lanes.find((item) => item.id === laneId);
  if (!lane) return 0;
  let score = executionTargetValue(state, card, planned);
  if (card.abilityId === 'execution') {
    score += executionSetupValue(state, card, hand, planned, actionLimit, laneId);
  }
  if (lane.factor === 'no_abilities') return score - 7;
  if (card.abilityId === 'vore') return score + voreValue(state, laneId);
  if (card.abilityId === 'resurrect') {
    const target = latestResurrectTarget(state);
    if (!target || !hasResurrectSpace(state, laneId)) return score - 8;
    return score + 2 + Math.max(0, target.currentPower) * 0.3;
  }
  if (card.abilityId === 'shove') {
    const moves = shoveMoveCount(state, card, laneId, slot);
    if (!moves.total) return score - 8;
    return score + moves.total * (card.rarity === 'mythical' ? 1.1 : 0.55) + moves.enemies * 0.4;
  }
  return score;
}

function placementScore(
  state: ComplexGameState,
  card: ComplexCard,
  laneId: ComplexLaneId,
  slot: number,
  hand: readonly ComplexCard[],
  planned: readonly ComplexPlanPlay[],
  actionLimit: number,
) {
  const lane = state.lanes.find((item) => item.id === laneId);
  if (!lane) return Number.NEGATIVE_INFINITY;
  const ownCards = state.board.filter((item) => item.lane === laneId && item.ownerId === COMPLEX_BOT_USER_ID && !item.destroyed);
  const enemyCards = state.board.filter((item) => item.lane === laneId && item.ownerId !== COMPLEX_BOT_USER_ID && !item.destroyed);
  const ownPower = ownCards.reduce((total, item) => total + item.currentPower, 0);
  const enemyPower = enemyCards.reduce((total, item) => total + item.currentPower, 0);
  let score = (enemyPower - ownPower) * 0.08 + card.currentPower * 0.03;

  if (lane.factor === 'stampede') {
    score += ownCards.length < enemyCards.length ? 4 : ownCards.length === enemyCards.length ? 2 : -3;
  }
  if (lane.factor === 'lowest_wins') {
    const projectedOwnPower = ownPower + card.currentPower;
    const projectedGap = projectedOwnPower - enemyPower;
    if (enemyCards.length === 0) {
      // An occupied side wins an otherwise empty Lowest Wins lane.
      score += ownCards.length === 0 ? 4.5 : 1.5;
    } else {
      score += projectedGap < 0 ? 1.5 : projectedGap === 0 ? -1.5 : -5 - Math.min(projectedGap * 0.05, 3);
    }
  }
  if (lane.factor === 'air_plus_two' && card.elements.includes('Air')) score += 3;
  if (lane.factor === 'water_plus_two' && card.elements.includes('Water')) score += 3;
  if (lane.factor === 'earth_plus_two' && card.elements.includes('Earth')) score += 3;
  if (lane.factor === 'elemental_nexus' && card.elements.length > 1) score += 2;
  if (lane.factor === 'common_only' && card.rarity === 'common') score += 2;
  if (rarityLane[lane.factor] === card.rarity) score += 3;
  if (lane.factor === 'treasure_grounds' && card.abilityId === 'treasure_hunter') score += 2;
  if (lane.factor === 'no_abilities' && card.abilityId !== 'phase') score -= 0.5;
  return score + abilityPlacementScore(state, card, lane.id, slot, hand, planned, actionLimit);
}

export function buildComplexBotPlan(state: ComplexGameState): ComplexPlanPlay[] {
  if (state.phase !== 'planning') return [];
  const bot = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID);
  if (!bot) throw new Error('The Complex Mode bot is missing from this match.');

  const hand = bot.deck.filter((card) => bot.hand.includes(card.instanceId));
  const planned: ComplexPlanPlay[] = [];
  while (planned.length < hand.length) {
    const options: { play: ComplexPlanPlay; score: number }[] = [];
    const scoringState = projectStateAfterPlannedPlays(state, planned);
    for (const card of hand) {
      if (planned.some((entry) => entry.instance_id === card.instanceId)) continue;
      for (const lane of state.lanes) {
        if (lane.factor === 'fenced_off') continue;
        const capacity = lane.slotsByPlayer[COMPLEX_BOT_USER_ID] ?? 4;
        for (let slot = 0; slot < capacity; slot += 1) {
          const nullifierTarget = card.abilityId === 'nullified'
            ? getComplexNullifierTargets(state, card, lane.id)
              .sort((a, b) => b.currentPower - a.currentPower || (a.slot ?? 0) - (b.slot ?? 0))[0]
            : undefined;
          const choices: ComplexPlanPlay['choices'] = {
            ...(card.abilityId === 'brooder' || card.abilityId === 'allogenic'
              ? { side_user_id: COMPLEX_BOT_USER_ID }
              : {}),
            ...(card.abilityId === 'eco_builder' && card.rarity === 'mythical'
              ? (() => {
                const factors = getEcoBuilderChoiceFactors(state, lane.id);
                const index = factors.length
                  ? Math.floor(tieBreak(state.rngSeed ^ state.turn, `${card.cardId}:${lane.id}:factor`) * factors.length)
                  : -1;
                return index >= 0 ? { eco_builder_factor_id: factors[index] } : {};
              })()
              : {}),
            ...(nullifierTarget ? { nullifier_target_instance_id: nullifierTarget.instanceId } : {}),
          };
          const play: ComplexPlanPlay = {
            instance_id: card.instanceId,
            lane: lane.id,
            slot,
            ...(Object.keys(choices).length ? { choices } : {}),
          };
          const candidate = [...planned, play];
          if (validateComplexPlan(state, COMPLEX_BOT_USER_ID, candidate).length) continue;
          const actionLimit = botActionLimit(state, planned);
          options.push({
            play,
            score: placementScore(scoringState, card, lane.id, slot, hand, planned, actionLimit)
              + tieBreak(state.rngSeed ^ Math.imul(state.turn, 31), `${card.cardId}:${lane.id}:${slot}`),
          });
        }
      }
    }
    options.sort((a, b) => b.score - a.score);
    const selected = options[0]?.play;
    if (!selected) break;
    planned.push(selected);
  }
  return planned;
}
