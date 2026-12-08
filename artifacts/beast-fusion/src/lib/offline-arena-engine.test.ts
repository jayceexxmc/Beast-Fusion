import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceOfflineArenaGame,
  calculateOfflineArenaSettlement,
  continueOfflineArenaGame,
  createOfflineArenaGame,
  createOfflineArenaSchedule,
  type OfflineArenaCard,
  type OfflineArenaGame,
} from './offline-arena-engine';

function testDeck(prefix: string): OfflineArenaCard[] {
  return Array.from({ length: 12 }, (_, index) => ({
    id: `${prefix}-${index}`,
    name: `${prefix} card ${index}`,
    element: (['Air', 'Water', 'Earth'] as const)[index % 3],
    secondary_element: index % 4 === 0 ? 'Water' : null,
    tertiary_element: null,
    category: 'Animal',
    rarity: index % 6 === 0 ? 'mythical' : 'common',
    power: Math.floor(index / 2),
  }));
}

test('local Arena objectives include each Power style, triple targets, and dual elements', () => {
  const schedule = createOfflineArenaSchedule(() => 0.37);
  assert.equal(schedule.length, 6);
  assert.deepEqual(new Set(schedule.map((challenge) => challenge.rank)), new Set(['Highest', 'Lowest', 'Range']));
  assert.ok(schedule.some((challenge) => challenge.biomes?.length === 2));
  for (const challenge of schedule) {
    assert.equal(challenge.ranked, false);
    assert.equal(challenge.category, undefined);
    if (challenge.rank === 'Range') {
      assert.equal(challenge.powers?.length, 3);
      assert.equal(new Set(challenge.powers).size, 3);
      assert.ok(challenge.powers?.every((power) => power >= 0 && power <= 10));
    } else {
      assert.equal(challenge.powers, undefined);
    }
  }
});

test('local Arena turns save a reveal, draw one card per turn, and complete after six turns', () => {
  let randomCalls = 0;
  const random = () => ((randomCalls++ * 0.29) % 1);
  let game = createOfflineArenaGame({
    id: 'arena-match-test',
    deckId: 'deck-1',
    deckName: 'Starter roster',
    botName: 'Test bot',
    playerDeck: testDeck('player'),
    botDeck: testDeck('bot'),
    random,
  });

  assert.equal(game.currentTurn, 0);
  assert.equal(game.playerDeck.length, 12);
  const firstHand = game.playerDeck.slice(0, 5);
  assert.equal(firstHand.length, 5);
  const first = advanceOfflineArenaGame(game, firstHand[0]!.id, random);
  assert.equal(first.currentTurn, 1);
  assert.ok(first.reveal);
  assert.equal(first.turns.length, 1);
  assert.throws(() => advanceOfflineArenaGame(first, firstHand[1]!.id, random), /continue to the next/i);
  game = continueOfflineArenaGame(first);
  assert.equal(game.reveal, null);
  assert.equal(game.playerDeck.slice(0, 6).filter((card) => !game.usedPlayerCards.includes(card.id)).length, 5);

  while (game.status === 'active') {
    const drawCount = Math.min(game.playerDeck.length, 5 + game.currentTurn);
    const nextCard = game.playerDeck.slice(0, drawCount).find((card) => !game.usedPlayerCards.includes(card.id));
    assert.ok(nextCard);
    game = advanceOfflineArenaGame(game, nextCard.id, random);
    if (game.status === 'active') game = continueOfflineArenaGame(game);
  }

  assert.equal(game.currentTurn, 6);
  assert.equal(game.turns.length, 6);
  assert.equal(game.status, 'complete');
  assert.ok(game.outcome);
  assert.equal(game.usedPlayerCards.length, 6);
  assert.equal(game.usedBotCards.length, 6);
});

test('local Duel rewards preserve base rewards and stack Dominator, Point Leader, and streak bonuses', () => {
  const game: OfflineArenaGame = {
    id: 'reward-match',
    deckId: 'deck-1',
    deckName: 'Deck',
    botName: 'Bot',
    status: 'complete',
    outcome: 'win',
    schedule: [],
    playerDeck: [],
    botDeck: [],
    currentTurn: 6,
    usedPlayerCards: [],
    usedBotCards: [],
    scores: [35, 20],
    turns: Array.from({ length: 6 }, (_, index) => ({
      turn: index + 1,
      challenge: { biome: 'Air', rank: 'Highest' as const },
      playerCardId: `p-${index}`,
      botCardId: `b-${index}`,
      playerParts: [],
      botParts: [],
      playerPoints: 6,
      botPoints: 3,
      scores: [index * 6, index * 3] as [number, number],
    })),
    reveal: null,
  };
  const reward = calculateOfflineArenaSettlement(game, 2);
  assert.deepEqual(reward, {
    outcome: 'win',
    baseCoins: 40,
    streak: 3,
    streakBonus: 15,
    dominatorMultiplier: 2,
    pointLeaderMultiplier: 2,
    pointLeaderTurns: 6,
    scoreMultiplier: 4,
    baseAccountXp: 100,
    levelUpCoins: 0,
    coins: 220,
    accountXp: 400,
  });
  assert.equal(calculateOfflineArenaSettlement(game, 2, 100).coins, 320);
});
