import {
  ALL_COMPLEX_ABILITIES,
  COMPLEX_LANES,
  COMPLEX_RARITIES,
  COMPLEX_MYTHICAL_DECK_LIMIT,
  COMPLEX_RARITY_DICE_COUNT,
  type ComplexAbilityId,
  type ComplexCardAbilityId,
  type ComplexElement,
  type ComplexLaneFactorId,
  type ComplexLaneId,
  type ComplexRarity,
} from './rules';

export const COMPLEX_DECK_SIZE = 16;
export const COMPLEX_STARTING_HAND_SIZE = 4;
export const COMPLEX_BASE_SLOTS_PER_SIDE = 4;

export type ComplexCardDefinition = {
  cardId: string;
  name: string;
  rarity: ComplexRarity;
  isGolden?: boolean;
  isMonochrome?: boolean;
  fusionBonus?: number | null;
  elements: ComplexElement[];
  abilityId: ComplexCardAbilityId;
  category: 'Animal' | 'Fusion' | 'Fakimal';
};

export type ComplexCardInstance = ComplexCardDefinition & {
  instanceId: string;
  basePower: number;
  currentPower: number;
  powerRolls: number[];
};

export type ComplexPlayerSetup = {
  playerId: string;
  deck: ComplexCardDefinition[];
};

export type ComplexLaneState = {
  id: ComplexLaneId;
  factor: ComplexLaneFactorId;
  slotsByPlayer: Record<string, number>;
};

export type ComplexTurnLimit = {
  limit: 5 | 6 | 7 | null;
  conflict: boolean;
};

export type ComplexMatchSetup = {
  phase: 'ready';
  turn: 0;
  firstRevealPlayerId: string;
  turnLimit: ComplexTurnLimit;
  players: {
    playerId: string;
    deck: ComplexCardInstance[];
    handInstanceIds: string[];
    drawPileInstanceIds: string[];
  }[];
  lanes: ComplexLaneState[];
};

export type RandomSource = () => number;

const DECK_LIMITS = new Map<string, number>();
  for (const ability of ALL_COMPLEX_ABILITIES) {
  if ('deckLimit' in ability) DECK_LIMITS.set(ability.id, ability.deckLimit);
}

export type ComplexDeckValidationOptions = {
  maxCardsPerRarity?: number;
  allowOneRarityBonus?: boolean;
  maxMythicalCards?: number;
  maxMythicalCardsWithRarityBonus?: number;
};

export function validateComplexDeck(
  deck: readonly ComplexCardDefinition[],
  options: ComplexDeckValidationOptions = {},
): string[] {
  const issues: string[] = [];
  const maxCardsPerRarity = options.maxCardsPerRarity ?? 3;
  const allowOneRarityBonus = options.allowOneRarityBonus ?? true;
  const maxMythicalCards = options.maxMythicalCards ?? COMPLEX_MYTHICAL_DECK_LIMIT;
  const maxMythicalCardsWithRarityBonus =
    options.maxMythicalCardsWithRarityBonus ?? maxMythicalCards;
  if (deck.length !== COMPLEX_DECK_SIZE) {
    issues.push(`A Complex Mode deck must contain exactly ${COMPLEX_DECK_SIZE} cards.`);
  }

  if (new Set(deck.map((card) => card.cardId)).size !== deck.length) {
    issues.push('A Complex Mode deck cannot contain duplicate cards.');
  }

  const rarityCounts = new Map<ComplexRarity, number>();
  const tripleFusionCounts = new Map<ComplexRarity, number>();
  const abilityCounts = new Map<string, number>();
  let goldenCount = 0;
  let monochromeCount = 0;
  for (const card of deck) {
    if (card.isGolden && card.isMonochrome) {
      issues.push(`${card.name} cannot be both Golden and Monochrome.`);
    }
    if (card.isGolden) goldenCount += 1;
    if (card.isMonochrome) monochromeCount += 1;
    const isStandardRarity = COMPLEX_RARITIES.includes(card.rarity as typeof COMPLEX_RARITIES[number]);
    if (!isStandardRarity && !(card.rarity === 'one_of_one' && card.category === 'Fakimal')) {
      issues.push(`${card.name} has a rarity that Complex Mode does not support.`);
      continue;
    }
    const ability = ALL_COMPLEX_ABILITIES.find((item) => item.id === card.abilityId);
    if (ability && 'fakimalOnly' in ability && ability.fakimalOnly && card.category !== 'Fakimal') {
      issues.push(`${ability.name} is reserved for Fakimals.`);
    }
    if (card.rarity !== 'one_of_one') {
      rarityCounts.set(card.rarity, (rarityCounts.get(card.rarity) ?? 0) + 1);
    }
    abilityCounts.set(card.abilityId, (abilityCounts.get(card.abilityId) ?? 0) + 1);
    if (card.category === 'Fusion' && card.rarity !== 'one_of_one' && new Set(card.elements).size === 3) {
      tripleFusionCounts.set(card.rarity, (tripleFusionCounts.get(card.rarity) ?? 0) + 1);
    }
    if (card.elements.length < 1 || card.elements.length > 3) {
      issues.push(`${card.name} must have one to three elements.`);
    }
  }

  const baseLimitForRarity = (rarity: ComplexRarity) =>
    rarity === 'mythical' ? maxMythicalCards : maxCardsPerRarity;
  const maxForRarity = (rarity: ComplexRarity) => rarity === 'mythical'
    ? (allowOneRarityBonus ? maxMythicalCardsWithRarityBonus : maxMythicalCards)
    : maxCardsPerRarity + (allowOneRarityBonus ? 1 : 0);
  const bonusTiers = [...rarityCounts.entries()].filter(([rarity, count]) =>
    maxForRarity(rarity) > baseLimitForRarity(rarity) && count > baseLimitForRarity(rarity),
  ).length;
  const exceedsTierLimit = [...rarityCounts.entries()].some(([rarity, count]) =>
    count > maxForRarity(rarity));
  const mythicalLimit = allowOneRarityBonus
    ? maxMythicalCardsWithRarityBonus
    : maxMythicalCards;
  if ((rarityCounts.get('mythical') ?? 0) > mythicalLimit) {
    issues.push(maxMythicalCardsWithRarityBonus > maxMythicalCards && allowOneRarityBonus
      ? `A Complex Mode deck may contain at most ${maxMythicalCardsWithRarityBonus} Mythical cards, and the fourth must use the one-rarity bonus.`
      : `A Complex Mode deck may contain at most ${mythicalLimit} Mythical cards.`);
  }
  if (exceedsTierLimit || bonusTiers > (allowOneRarityBonus ? 1 : 0)) {
    issues.push(maxCardsPerRarity === 3 && allowOneRarityBonus
      ? 'A deck may have up to four cards in only one rarity tier and up to three in every other tier.'
      : `A deck may have up to ${maxCardsPerRarity} cards per rarity, with one chosen rarity allowed ${maxCardsPerRarity + 1}.`);
  }
  if (goldenCount > 1) issues.push('A Complex Mode deck may contain at most one Golden card.');
  if (monochromeCount > 1) issues.push('A Complex Mode deck may contain at most one Monochrome card.');
  for (const [rarity, count] of tripleFusionCounts) {
    if (count > 1) issues.push(`Only one triple-element Fusion is allowed in the ${rarity} rarity tier.`);
  }
  for (const [abilityId, limit] of DECK_LIMITS) {
    if ((abilityCounts.get(abilityId) ?? 0) > limit) {
        issues.push(`${ALL_COMPLEX_ABILITIES.find((ability) => ability.id === abilityId)!.name} is limited to ${limit} per deck.`);
    }
  }
  return [...new Set(issues)];
}

function randomIndex(random: RandomSource, max: number): number {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new Error('Complex Mode random source must return values from 0 up to, but not including, 1.');
  }
  return Math.floor(value * max);
}

export function rollComplexPower(rarity: ComplexRarity, random: RandomSource): { power: number; rolls: number[] } {
  const diceCount = rarity === 'one_of_one'
    ? randomIndex(random, 4) + 3
    : COMPLEX_RARITY_DICE_COUNT[rarity];
  const rolls = Array.from({ length: diceCount }, () => randomIndex(random, 4) + 1);
  return { power: rolls.reduce((total, roll) => total + roll, 0), rolls };
}

function shuffled<T>(items: readonly T[], random: RandomSource): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = randomIndex(random, index + 1);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

export function complexTurnLimit(factors: readonly ComplexLaneFactorId[]): ComplexTurnLimit {
  const hasFiveTurnFactor = factors.includes('only_five_turns');
  const hasSevenTurnFactor = factors.includes('turn_seven');
  if (hasFiveTurnFactor && hasSevenTurnFactor) return { limit: null, conflict: true };
  if (hasFiveTurnFactor) return { limit: 5, conflict: false };
  if (hasSevenTurnFactor) return { limit: 7, conflict: false };
  return { limit: 6, conflict: false };
}

export function createComplexMatch(
  players: readonly [ComplexPlayerSetup, ComplexPlayerSetup],
  laneFactors: readonly [ComplexLaneFactorId, ComplexLaneFactorId, ComplexLaneFactorId],
  firstRevealPlayerId: string,
  random: RandomSource,
): ComplexMatchSetup {
  const [first, second] = players;
  if (!first.playerId || !second.playerId || first.playerId === second.playerId) {
    throw new Error('Complex Mode requires two different players.');
  }
  if (firstRevealPlayerId !== first.playerId && firstRevealPlayerId !== second.playerId) {
    throw new Error('The first reveal player must be one of the two players.');
  }

  for (const player of players) {
    const issues = validateComplexDeck(player.deck);
    if (issues.length) throw new Error(`${player.playerId}: ${issues.join(' ')}`);
  }

  const lanes = COMPLEX_LANES.map((id, index) => ({
    id,
    factor: laneFactors[index],
    slotsByPlayer: Object.fromEntries(players.map((player) => [
      player.playerId,
      COMPLEX_BASE_SLOTS_PER_SIDE + (laneFactors[index] === 'overcrowded' ? 1 : 0),
    ])),
  }));

  return {
    phase: 'ready',
    turn: 0,
    firstRevealPlayerId,
    turnLimit: complexTurnLimit(laneFactors),
    players: players.map((player) => {
      const deck = shuffled(player.deck, random).map((definition, index) => {
        const result = rollComplexPower(definition.rarity, random);
        const fusionBonus = definition.category === 'Fusion' ? definition.fusionBonus ?? 0 : 0;
        return {
          ...definition,
          instanceId: `${player.playerId}:${index}:${definition.cardId}`,
          basePower: result.power + fusionBonus,
          currentPower: result.power + fusionBonus,
          powerRolls: result.rolls,
        };
      });
      return {
        playerId: player.playerId,
        deck,
        handInstanceIds: deck.slice(0, COMPLEX_STARTING_HAND_SIZE).map((card) => card.instanceId),
        drawPileInstanceIds: deck.slice(COMPLEX_STARTING_HAND_SIZE).map((card) => card.instanceId),
      };
    }),
    lanes,
  };
}

export function actionsAvailable(turn: number, commanderPlayedThisTurn = false): number {
  const normal = turn === 1 ? 2
    : turn === 2 || turn === 3 ? 1
      : turn === 7 ? 3
        : turn % 2 === 0 ? 2 : 1;
  return normal + (commanderPlayedThisTurn ? 1 : 0);
}

export type ComplexLanePowerResult = {
  winner: 'first' | 'second' | 'tie';
  firstPower: number;
  secondPower: number;
  firstCardCount?: number;
  secondCardCount?: number;
};

export function compareComplexLanePower(
  firstPower: number,
  secondPower: number,
  factor: ComplexLaneFactorId,
  firstCardCount?: number,
  secondCardCount?: number,
): ComplexLanePowerResult {
  const firstScore = factor === 'stampede' ? firstCardCount ?? 0 : firstPower;
  const secondScore = factor === 'stampede' ? secondCardCount ?? 0 : secondPower;
  const hasLowestWinCounts = factor === 'lowest_wins'
    && firstCardCount !== undefined
    && secondCardCount !== undefined;
  const winner = hasLowestWinCounts && firstCardCount === 0 && secondCardCount === 0
    ? 'tie'
    : hasLowestWinCounts && firstCardCount === 0
      ? 'second'
      : hasLowestWinCounts && secondCardCount === 0
        ? 'first'
        : firstScore === secondScore
          ? 'tie'
          : factor === 'lowest_wins'
            ? firstScore < secondScore ? 'first' : 'second'
            : firstScore > secondScore ? 'first' : 'second';
  const includesCounts = factor === 'stampede' || hasLowestWinCounts;
  return {
    winner,
    firstPower,
    secondPower,
    ...(includesCounts ? { firstCardCount: firstCardCount ?? 0, secondCardCount: secondCardCount ?? 0 } : {}),
  };
}

export type ComplexMatchResult = {
  winner: 'first' | 'second' | 'tie';
  laneWinners: ('first' | 'second' | 'tie')[];
  combinedPowerDifferential: number;
  decidedBy: 'lanes' | 'combined_power' | 'true_tie';
};

export function decideComplexMatch(
  laneResults: readonly ComplexLanePowerResult[],
): ComplexMatchResult {
  if (laneResults.length !== 3) throw new Error('Complex Mode match results require exactly three lanes.');
  const firstLanes = laneResults.filter((lane) => lane.winner === 'first').length;
  const secondLanes = laneResults.filter((lane) => lane.winner === 'second').length;
  const differential = laneResults.reduce((total, lane) => total + lane.firstPower - lane.secondPower, 0);

  if (firstLanes >= 2) {
    return { winner: 'first', laneWinners: laneResults.map((lane) => lane.winner), combinedPowerDifferential: differential, decidedBy: 'lanes' };
  }
  if (secondLanes >= 2) {
    return { winner: 'second', laneWinners: laneResults.map((lane) => lane.winner), combinedPowerDifferential: differential, decidedBy: 'lanes' };
  }
  if (differential === 0) {
    return { winner: 'tie', laneWinners: laneResults.map((lane) => lane.winner), combinedPowerDifferential: differential, decidedBy: 'true_tie' };
  }
  return { winner: differential > 0 ? 'first' : 'second', laneWinners: laneResults.map((lane) => lane.winner), combinedPowerDifferential: differential, decidedBy: 'combined_power' };
}
