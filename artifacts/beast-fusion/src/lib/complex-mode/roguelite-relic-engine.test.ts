import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyRogueliteBattleStartCurses,
  applyRogueliteBattleStartRelics,
  createComplexState,
  resolveComplexTurn,
  validateComplexPlan,
  type ComplexCardInput,
  type ComplexPlanPlay,
} from '@workspace/game-engines';

function deck(prefix: string, element = 'Air'): ComplexCardInput[] {
  return Array.from({ length: 16 }, (_, index) => ({
    cardId: `${prefix}-${index}`,
    name: `${prefix} card ${index + 1}`,
    rarity: 'common',
    elements: [element],
    abilityId: 'sprayer',
    category: 'Animal',
  }));
}

function makeRogueliteState(seed = 9142) {
  const state = createComplexState('player', 'bot', deck('player'), deck('bot'), seed, { ruleset: 'roguelite' });
  for (const lane of state.lanes) lane.factor = 'no_abilities';
  state.roguelite = {
    level: 1,
    boss: false,
    opponentName: 'Test Bot',
    playerUserId: 'player',
    playerRelics: [],
    botRelics: [],
    cursedRelics: [],
  };
  return state;
}

test('modified Rogue Run cards use exact fixed Power and have no D4 rolls', () => {
  const playerDeck = deck('player').map((card, index) => index === 0
    ? { ...card, fixedPower: 16 }
    : card);
  const state = createComplexState('player', 'bot', playerDeck, deck('bot'), 214, { ruleset: 'roguelite' });
  const modifiedCard = state.players[0].deck.find((card) => card.cardId === 'player-0')!;

  assert.equal(modifiedCard.fixedPower, 16);
  assert.deepEqual(modifiedCard.powerRolls, []);
  assert.equal(modifiedCard.basePower, 16);
  assert.equal(modifiedCard.currentPower, 16);
});

test('fixed Power cards cannot be inserted into standard Complex Mode decks', () => {
  const playerDeck = deck('player').map((card, index) => index === 0
    ? { ...card, fixedPower: 16 }
    : card);
  assert.throws(
    () => createComplexState('player', 'bot', playerDeck, deck('bot'), 214),
    /fixed Power reserved for Rogue Run/,
  );
});

function relic(id: string) {
  return { id, name: id, description: id };
}

test('Withering Crown affects only the starting hand and Lane Lock is announced before Turn 3', () => {
  const state = makeRogueliteState();
  const player = state.players[0];
  state.roguelite!.cursedRelics = [relic('withering_crown'), relic('lane_lock')];
  const startingHand = new Set(player.hand);
  const before = new Map(player.deck.map((card) => [card.instanceId, card.currentPower]));

  applyRogueliteBattleStartCurses(state);
  const target = state.roguelite!.laneLockTarget;
  assert.ok(target);
  assert.equal(state.roguelite!.lockedLane, undefined);
  for (const card of player.deck) {
    assert.equal(card.currentPower, before.get(card.instanceId)! - (startingHand.has(card.instanceId) ? 2 : 0));
  }

  applyRogueliteBattleStartCurses(state);
  assert.equal(state.roguelite!.laneLockTarget, target);
  for (const card of player.deck) {
    assert.equal(card.currentPower, before.get(card.instanceId)! - (startingHand.has(card.instanceId) ? 2 : 0));
  }

  const turnTwo = resolveComplexTurn(state, { player: [], bot: [] });
  assert.equal(turnTwo.turn, 2);
  assert.equal(turnTwo.roguelite!.lockedLane, undefined);
  assert.equal(turnTwo.roguelite!.laneLockTarget, target);

  const turnThree = resolveComplexTurn(turnTwo, { player: [], bot: [] });
  assert.equal(turnThree.turn, 3);
  assert.equal(turnThree.roguelite!.lockedLane, target);
  assert.ok(turnThree.events.some((event) => event.includes(`Lane Lock sealed the ${target} lane`)));
});

test('Hollow Heart removes one Power from the strongest allied card each turn', () => {
  const state = makeRogueliteState();
  const player = state.players[0];
  const instanceId = player.hand[0]!;
  const card = player.deck.find((item) => item.instanceId === instanceId)!;
  card.abilityId = 'none';
  const initialPower = card.currentPower;
  state.roguelite!.cursedRelics = [relic('hollow_heart')];

  const resolved = resolveComplexTurn(state, {
    player: [{ instance_id: instanceId, lane: 'middle', slot: 0 }],
    bot: [],
  });

  assert.equal(resolved.board.find((item) => item.instanceId === instanceId)?.currentPower, initialPower - 1);
});

test('Phase can be played into a Lane Lock lane while other cards remain blocked', () => {
  const state = makeRogueliteState();
  const player = state.players[0];
  state.roguelite!.cursedRelics = [relic('lane_lock')];
  state.roguelite!.laneLockTarget = 'left';
  state.roguelite!.lockedLane = 'left';
  const phaseCard = player.deck.find((item) => item.instanceId === player.hand[0])!;
  const regularCard = player.deck.find((item) => item.instanceId === player.hand[1])!;
  phaseCard.abilityId = 'phase';

  assert.deepEqual(validateComplexPlan(state, player.userId, [
    { instance_id: phaseCard.instanceId, lane: 'left', slot: 0 },
  ]), []);
  assert.ok(validateComplexPlan(state, player.userId, [
    { instance_id: regularCard.instanceId, lane: 'left', slot: 0 },
  ]).some((issue) => issue.includes('Lane Lock prevents playing cards')));
});

test('Quick Deployment lets the first Turn 2 card use no play action', () => {
  const state = makeRogueliteState();
  state.turn = 2;
  state.roguelite!.playerRelics = [relic('quick_deployment')];
  const player = state.players[0];
  const plan: ComplexPlanPlay[] = player.hand.slice(0, 2).map((instance_id, slot) => ({
    instance_id,
    lane: 'left',
    slot,
  }));

  assert.deepEqual(validateComplexPlan(state, player.userId, plan), []);
  const resolved = resolveComplexTurn(state, { player: plan, bot: [] });
  assert.equal(resolved.board.filter((card) => card.ownerId === player.userId).length, 2);
});

test('Last Word adds its final-card bonus at match end', () => {
  const state = makeRogueliteState();
  state.turn = state.turnLimit;
  state.roguelite!.playerRelics = [relic('last_word')];
  const player = state.players[0];
  const opponent = state.players[1];
  const ownInstance = player.hand[0]!;
  const enemyInstance = opponent.hand[0]!;
  const ownCard = player.deck.find((card) => card.instanceId === ownInstance)!;
  const enemyCard = opponent.deck.find((card) => card.instanceId === enemyInstance)!;
  const basePower = ownCard.currentPower;

  const resolved = resolveComplexTurn(state, {
    player: [{ instance_id: ownInstance, lane: 'left', slot: 0 }],
    bot: [{ instance_id: enemyInstance, lane: 'right', slot: 0 }],
  });

  assert.equal(resolved.phase, 'complete');
  assert.equal(resolved.board.find((card) => card.instanceId === ownInstance)?.currentPower, basePower + 4);
});

test('non-Boss bot battle relics resolve for the bot owner', () => {
  const state = makeRogueliteState();
  const bot = state.players[1];
  state.roguelite!.botRelics = [relic('tidal_crown')];
  const playedInstance = bot.hand[0]!;
  const playedCard = bot.deck.find((card) => card.instanceId === playedInstance)!;
  const ally = bot.deck.find((card) => !bot.hand.includes(card.instanceId))!;
  playedCard.elements = ['Water'];
  ally.elements = ['Water'];
  ally.lane = 'middle';
  ally.slot = 0;
  ally.revealed = true;
  state.board.push(ally);
  const basePower = playedCard.currentPower;

  const resolved = resolveComplexTurn(state, {
    player: [],
    bot: [{ instance_id: playedInstance, lane: 'middle', slot: 1 }],
  });

  assert.equal(resolved.board.find((card) => card.instanceId === playedInstance)?.currentPower, basePower + 2);
});

test('Lane Breaker moves into an enemy-occupied lane and grants +2 Power', () => {
  const state = makeRogueliteState();
  const player = state.players[0];
  const bot = state.players[1];
  state.roguelite!.playerRelics = [relic('lane_breaker')];
  const mover = player.deck.find((card) => !player.hand.includes(card.instanceId))!;
  const enemyCard = bot.deck.find((card) => !bot.hand.includes(card.instanceId))!;
  mover.lane = 'left';
  mover.slot = 0;
  mover.revealed = true;
  enemyCard.lane = 'right';
  enemyCard.slot = 0;
  enemyCard.revealed = true;
  state.board.push(mover, enemyCard);
  const basePower = mover.currentPower;
  const plan: ComplexPlanPlay[] = [{
    instance_id: mover.instanceId,
    action: 'move',
    lane: 'right',
    slot: 0,
    choices: { roguelite_move_relic: 'lane_breaker' },
  }];

  assert.deepEqual(validateComplexPlan(state, player.userId, plan), []);
  const resolved = resolveComplexTurn(state, { player: plan, bot: [] });
  assert.equal(resolved.board.find((card) => card.instanceId === mover.instanceId)?.lane, 'right');
  assert.equal(resolved.board.find((card) => card.instanceId === mover.instanceId)?.currentPower, basePower + 2);
});

test('Boss Preparation gives one random allied card +5 Power before a Boss battle', () => {
  const state = makeRogueliteState();
  state.roguelite!.boss = true;
  state.roguelite!.playerRelics = [relic('boss_preparation')];
  const player = state.players[0];
  const previous = new Map(player.deck.map((card) => [card.instanceId, card.currentPower]));

  applyRogueliteBattleStartRelics(state, ['sprayer', 'grouper']);

  const increased = player.deck.filter((card) => card.currentPower - previous.get(card.instanceId)! === 5);
  assert.equal(increased.length, 1);
});
