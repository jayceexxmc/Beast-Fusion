import type { Challenge, ElementType } from './beast-db';
import { cardPointParts } from './arena-scoring';
import type { PointPart, ScoringCard } from './arena-scoring';

export const OFFLINE_ARENA_TURNS = 6;
export const OFFLINE_ARENA_OPENING_HAND = 5;
export const OFFLINE_ARENA_LEVEL_UP_COINS = 100;

const ELEMENTS: ElementType[] = ['Air', 'Water', 'Earth'];

export type OfflineArenaCard = ScoringCard & {
  id: string;
  name: string;
  imagePath?: string;
  species?: string;
  artSeed?: number | null;
};

export type OfflineArenaOutcome = 'win' | 'loss' | 'draw';

export type OfflineArenaTurn = {
  turn: number;
  challenge: Challenge;
  playerCardId: string;
  botCardId: string;
  playerParts: PointPart[];
  botParts: PointPart[];
  playerPoints: number;
  botPoints: number;
  scores: [number, number];
};

export type OfflineArenaSettlement = {
  outcome: OfflineArenaOutcome;
  baseCoins: number;
  streak: number;
  streakBonus: number;
  scoreMultiplier: number;
  dominatorMultiplier: number;
  pointLeaderMultiplier: number;
  pointLeaderTurns: number;
  baseAccountXp: number;
  levelUpCoins: number;
  coins: number;
  accountXp: number;
};

export type OfflineArenaGame = {
  id: string;
  deckId: string;
  deckName: string;
  botName: string;
  status: 'active' | 'complete';
  outcome: OfflineArenaOutcome | null;
  schedule: Challenge[];
  playerDeck: OfflineArenaCard[];
  botDeck: OfflineArenaCard[];
  currentTurn: number;
  usedPlayerCards: string[];
  usedBotCards: string[];
  scores: [number, number];
  turns: OfflineArenaTurn[];
  reveal: OfflineArenaTurn | null;
  settlement?: OfflineArenaSettlement;
  rewardReceipt?: {
    coins: number;
    accountXp: number;
    totalXp: number;
    level: number;
    balance: number;
  };
};

function randomIndex(length: number, random: () => number): number {
  if (!Number.isInteger(length) || length < 1) throw new Error('The local Arena random range is invalid.');
  const value = random();
  return Math.min(length - 1, Math.max(0, Math.floor(value * length)));
}

export function shuffleOfflineArena<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = randomIndex(index + 1, random);
    [shuffled[index], shuffled[other]] = [shuffled[other]!, shuffled[index]!];
  }
  return shuffled;
}

function randomPowerTargets(random: () => number): number[] {
  return shuffleOfflineArena(Array.from({ length: 11 }, (_, power) => power), random)
    .slice(0, 3)
    .sort((left, right) => left - right);
}

export function createOfflineArenaSchedule(random: () => number = Math.random): Challenge[] {
  const rankPool: Challenge['rank'][] = [
    'Highest',
    'Lowest',
    'Range',
    ...Array.from({ length: OFFLINE_ARENA_TURNS - 3 }, () => {
      const ranks: Challenge['rank'][] = ['Highest', 'Lowest', 'Range'];
      return ranks[randomIndex(ranks.length, random)]!;
    }),
  ];
  const shuffledRanks = shuffleOfflineArena(rankPool, random);
  const dualElementTurn = randomIndex(OFFLINE_ARENA_TURNS, random);
  return shuffledRanks.map((rank, index) => {
    const biomes = shuffleOfflineArena(ELEMENTS, random).slice(
      0,
      index === dualElementTurn || random() < 0.38 ? 2 : 1,
    );
    return {
      biome: biomes[0]!,
      biomes,
      rank,
      ranked: false,
      ...(rank === 'Range' ? { powers: randomPowerTargets(random) } : {}),
    };
  });
}

function assertDeck(deck: OfflineArenaCard[], label: string) {
  if (deck.length !== 12 || new Set(deck.map((card) => card.id)).size !== 12) {
    throw new Error(`${label} needs 12 different cards.`);
  }
  for (const card of deck) {
    if (!card.id || !Number.isSafeInteger(card.power) || card.power < 0 || card.power > 10) {
      throw new Error(`${label} contains a card with invalid Arena data.`);
    }
  }
}

export function createOfflineArenaGame(input: {
  id: string;
  deckId: string;
  deckName: string;
  botName: string;
  playerDeck: OfflineArenaCard[];
  botDeck: OfflineArenaCard[];
  random?: () => number;
}): OfflineArenaGame {
  const random = input.random ?? Math.random;
  assertDeck(input.playerDeck, 'Your deck');
  assertDeck(input.botDeck, 'The bot deck');
  return {
    id: input.id,
    deckId: input.deckId,
    deckName: input.deckName,
    botName: input.botName,
    status: 'active',
    outcome: null,
    schedule: createOfflineArenaSchedule(random),
    playerDeck: shuffleOfflineArena(input.playerDeck, random),
    botDeck: shuffleOfflineArena(input.botDeck, random),
    currentTurn: 0,
    usedPlayerCards: [],
    usedBotCards: [],
    scores: [0, 0],
    turns: [],
    reveal: null,
  };
}

function availableCards(deck: OfflineArenaCard[], usedIds: string[], turnIndex: number): OfflineArenaCard[] {
  const drawnCount = Math.min(deck.length, OFFLINE_ARENA_OPENING_HAND + turnIndex);
  const used = new Set(usedIds);
  return deck.slice(0, drawnCount).filter((card) => !used.has(card.id));
}

function chooseBotCard(
  candidates: OfflineArenaCard[],
  humanHand: OfflineArenaCard[],
  challenge: Challenge,
  turn: number,
  random: () => number,
): OfflineArenaCard {
  if (!candidates.length || !humanHand.length) throw new Error('No playable card remains for the local Arena turn.');
  const scored = candidates.map((card) => {
    const expectedPoints = humanHand.reduce((sum, humanCard) => {
      const parts = cardPointParts(card, challenge, turn, [humanCard]);
      return sum + parts.reduce((total, part) => total + part.points, 0);
    }, 0) / humanHand.length;
    return { card, expectedPoints };
  });
  const best = Math.max(...scored.map((entry) => entry.expectedPoints));
  const bestCards = scored.filter((entry) => entry.expectedPoints === best).map((entry) => entry.card);
  return bestCards[randomIndex(bestCards.length, random)]!;
}

export function advanceOfflineArenaGame(
  game: OfflineArenaGame,
  playerCardId: string,
  random: () => number = Math.random,
): OfflineArenaGame {
  if (game.status !== 'active') throw new Error('This local Arena match has already ended.');
  if (game.reveal) throw new Error('Continue to the next Arena turn before playing another card.');
  if (game.currentTurn >= OFFLINE_ARENA_TURNS) throw new Error('All six Arena turns have been played.');
  const challenge = game.schedule[game.currentTurn];
  if (!challenge) throw new Error('The saved Arena objective is missing.');
  const humanHand = availableCards(game.playerDeck, game.usedPlayerCards, game.currentTurn);
  const playerCard = humanHand.find((card) => card.id === playerCardId);
  if (!playerCard) throw new Error('Choose an unused card from your current hand.');
  const botHand = availableCards(game.botDeck, game.usedBotCards, game.currentTurn);
  const botCard = chooseBotCard(botHand, humanHand, challenge, game.currentTurn + 1, random);
  const turn = game.currentTurn + 1;
  const playerParts = cardPointParts(playerCard, challenge, turn, [botCard]);
  const botParts = cardPointParts(botCard, challenge, turn, [playerCard]);
  const playerPoints = playerParts.reduce((total, part) => total + part.points, 0);
  const botPoints = botParts.reduce((total, part) => total + part.points, 0);
  const scores: [number, number] = [
    game.scores[0] + playerPoints,
    game.scores[1] + botPoints,
  ];
  const result: OfflineArenaTurn = {
    turn,
    challenge,
    playerCardId: playerCard.id,
    botCardId: botCard.id,
    playerParts,
    botParts,
    playerPoints,
    botPoints,
    scores,
  };
  const currentTurn = turn;
  const outcome: OfflineArenaOutcome | null = currentTurn < OFFLINE_ARENA_TURNS
    ? null
    : scores[0] > scores[1] ? 'win' : scores[0] < scores[1] ? 'loss' : 'draw';
  return {
    ...game,
    status: outcome ? 'complete' : 'active',
    outcome,
    currentTurn,
    usedPlayerCards: [...game.usedPlayerCards, playerCard.id],
    usedBotCards: [...game.usedBotCards, botCard.id],
    scores,
    turns: [...game.turns, result],
    reveal: result,
  };
}

export function continueOfflineArenaGame(game: OfflineArenaGame): OfflineArenaGame {
  if (game.status !== 'active' || !game.reveal) return game;
  return { ...game, reveal: null };
}

export function calculateOfflineArenaSettlement(
  game: OfflineArenaGame,
  previousWinStreak: number,
  levelUpCoins = 0,
): OfflineArenaSettlement {
  if (game.status !== 'complete' || !game.outcome || game.turns.length !== OFFLINE_ARENA_TURNS) {
    throw new Error('Finish all six turns before settling local Arena rewards.');
  }
  if (!Number.isSafeInteger(previousWinStreak) || previousWinStreak < 0) {
    throw new Error('The saved local Arena streak is invalid.');
  }
  if (!Number.isSafeInteger(levelUpCoins) || levelUpCoins < 0) {
    throw new Error('The local account level reward is invalid.');
  }
  const baseCoins = game.outcome === 'win' ? 40 : game.outcome === 'loss' ? 15 : 25;
  const baseAccountXp = game.outcome === 'win' ? 100 : game.outcome === 'loss' ? 40 : 70;
  const pointLeaderTurns = game.turns.filter((turn) => turn.playerPoints > turn.botPoints).length;
  const dominatorMultiplier = game.scores[0] >= 30 ? 2 : 1;
  const pointLeaderMultiplier = pointLeaderTurns >= 4 ? 2 : 1;
  const scoreMultiplier = dominatorMultiplier * pointLeaderMultiplier;
  const streak = game.outcome === 'win' ? previousWinStreak + 1 : 0;
  const streakBonus = game.outcome === 'win' ? streak * 5 : 0;
  return {
    outcome: game.outcome,
    baseCoins,
    streak,
    streakBonus,
    scoreMultiplier,
    dominatorMultiplier,
    pointLeaderMultiplier,
    pointLeaderTurns,
    baseAccountXp,
    levelUpCoins,
    coins: (baseCoins + streakBonus) * scoreMultiplier + levelUpCoins,
    accountXp: baseAccountXp * scoreMultiplier,
  };
}
