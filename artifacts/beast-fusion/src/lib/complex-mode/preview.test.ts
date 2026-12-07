import assert from 'node:assert/strict';
import test from 'node:test';
import { createComplexState, previewComplexTurn, projectComplexState, resolveComplexTurn, validateComplexPlan, type ComplexCardInput } from '@workspace/game-engines';

const rarities = [
  'common', 'common', 'common', 'common',
  'uncommon', 'uncommon', 'uncommon',
  'rare', 'rare', 'rare',
  'epic', 'epic', 'epic',
  'legendary', 'legendary', 'legendary',
] as const;

function deck(prefix: string): ComplexCardInput[] {
  return rarities.map((rarity, index) => ({
    cardId: `${prefix}-${index}`,
    name: `${prefix} ${index + 1}`,
    rarity,
    elements: [index % 2 ? 'Air' : 'Earth'],
    abilityId: 'sprayer',
    category: 'Animal',
  }));
}

test('Free Eden plays cost no actions and Frozen Wasteland blocks plays after Turn 3', () => {
  const state = createComplexState('player-a', 'player-b', deck('a'), deck('b'), 4271);
  const player = state.players.find((item) => item.userId === 'player-a')!;
  const cardsInHand = [...player.hand];
  assert.equal(cardsInHand.length >= 2, true);

  state.turn = 2;
  state.lanes.find((lane) => lane.id === 'middle')!.factor = 'free_eden';
  const freeEdenPlan = cardsInHand.slice(0, 2).map((instanceId, slot) => ({
    instance_id: instanceId,
    lane: 'middle' as const,
    slot,
  }));
  assert.deepEqual(validateComplexPlan(state, 'player-a', freeEdenPlan), []);

  state.lanes.find((lane) => lane.id === 'middle')!.factor = 'frozen_wasteland';
  const frozenLanePlan = [freeEdenPlan[0]!];
  state.turn = 3;
  assert.deepEqual(validateComplexPlan(state, 'player-a', frozenLanePlan), []);
  state.turn = 4;
  assert(
    validateComplexPlan(state, 'player-a', frozenLanePlan)
      .some((issue) => issue.includes('Frozen Wasteland') && issue.includes('Turn 3')),
  );
});

test('Crystal Cavern grants +7 to cards at 7 Power or less, but not at 8', () => {
  const state = createComplexState('player-a', 'player-b', deck('a'), deck('b'), 8123);
  const lane = state.lanes.find((item) => item.id === 'middle')!;
  lane.factor = 'crystal_cavern';
  const player = state.players.find((item) => item.userId === 'player-a')!;
  const [sevenPower, eightPower] = player.deck;
  assert.ok(sevenPower);
  assert.ok(eightPower);
  player.hand = player.hand.filter((id) => id !== sevenPower.instanceId && id !== eightPower.instanceId);
  sevenPower.currentPower = 7;
  sevenPower.basePower = 7;
  sevenPower.lane = 'middle';
  sevenPower.slot = 0;
  sevenPower.revealed = true;
  eightPower.currentPower = 8;
  eightPower.basePower = 8;
  eightPower.lane = 'middle';
  eightPower.slot = 1;
  eightPower.revealed = true;
  state.board.push(sevenPower, eightPower);

  const resolved = resolveComplexTurn(state, { 'player-a': [], 'player-b': [] });

  assert.equal(resolved.board.find((card) => card.instanceId === sevenPower.instanceId)?.currentPower, 14);
  assert.equal(resolved.board.find((card) => card.instanceId === eightPower.instanceId)?.currentPower, 8);
  assert.ok(resolved.board.find((card) => card.instanceId === sevenPower.instanceId)?.powerChanges
    ?.some((change) => change.sourceId === 'crystal_cavern' && change.amount === 7));
});

test('Heavy is limited to one card per lane for each player', () => {
  const heavyDeck = (prefix: string) => deck(prefix).map((card, index) =>
    index < 2 ? { ...card, abilityId: 'heavy' } : card);
  const state = createComplexState('player-a', 'player-b', heavyDeck('a'), heavyDeck('b'), 63910);
  state.turn = 4;
  const player = state.players.find((item) => item.userId === 'player-a')!;
  const opponent = state.players.find((item) => item.userId === 'player-b')!;
  const [firstHeavy, secondHeavy] = player.deck.filter((card) => card.abilityId === 'heavy');
  assert.ok(firstHeavy);
  assert.ok(secondHeavy);

  player.hand = [firstHeavy.instanceId, secondHeavy.instanceId];
  const duplicatePlan = [
    { instance_id: firstHeavy.instanceId, lane: 'left' as const, slot: 0 },
    { instance_id: secondHeavy.instanceId, lane: 'left' as const, slot: 1 },
  ];
  assert(
    validateComplexPlan(state, 'player-a', duplicatePlan)
      .some((issue) => issue.includes('Only one Heavy card per lane per player')),
  );

  player.hand = [secondHeavy.instanceId];
  firstHeavy.lane = 'left';
  firstHeavy.slot = 0;
  firstHeavy.revealed = true;
  state.board.push(firstHeavy);
  assert(
    validateComplexPlan(state, 'player-a', [
      { instance_id: secondHeavy.instanceId, lane: 'left', slot: 1 },
    ]).some((issue) => issue.includes('Only one Heavy card per lane per player')),
  );

  const opponentHeavy = opponent.deck.find((card) => card.abilityId === 'heavy')!;
  opponent.hand = opponent.hand.filter((instanceId) => instanceId !== opponentHeavy.instanceId);
  opponentHeavy.lane = 'right';
  opponentHeavy.slot = 0;
  opponentHeavy.revealed = true;
  state.board.push(opponentHeavy);
  assert.deepEqual(validateComplexPlan(state, 'player-a', [
    { instance_id: secondHeavy.instanceId, lane: 'right', slot: 0 },
  ]), []);
});

test('lane preview resolves the proposed card without mutating the match or exposing the opponent hand', () => {
  const state = createComplexState('player-a', 'player-b', deck('a'), deck('b'), 12345);
  const player = state.players.find((item) => item.userId === 'player-a');
  const card = player?.deck.find((item) => item.ownerId === 'player-a');
  assert.ok(card);
  player.hand = [card.instanceId];

  const preview = previewComplexTurn(state, 'player-a', [{
    instance_id: card.instanceId,
    lane: 'left',
    slot: 0,
  }]);

  assert.equal(preview.state.board.some((item) => item.instanceId === card.instanceId && item.lane === 'left'), true);
  assert.equal(state.board.some((item) => item.instanceId === card.instanceId), false);
  assert.equal('hand' in preview.state.opponent, false);
});

test('lane preview separates the hovered card change from earlier planned cards', () => {
  const state = createComplexState('player-a', 'player-b', deck('a'), deck('b'), 12345);
  const player = state.players.find((item) => item.userId === 'player-a');
  assert.ok(player);
  // This scenario needs two normal plays; Turn 2 only grants one action.
  state.turn = 4;
  state.lanes.forEach((lane) => { lane.factor = 'no_abilities'; });
  const first = player.deck[0]!;
  const hovered = player.deck[1]!;
  first.basePower = 10;
  first.currentPower = 10;
  hovered.basePower = 3;
  hovered.currentPower = 3;
  player.hand = [first.instanceId, hovered.instanceId];

  const earlierPlan = [{ instance_id: first.instanceId, lane: 'right' as const, slot: 0 }];
  const fullPlan = [...earlierPlan, { instance_id: hovered.instanceId, lane: 'right' as const, slot: 1 }];
  const baseline = previewComplexTurn(state, 'player-a', earlierPlan);
  const projected = previewComplexTurn(state, 'player-a', fullPlan);
  assert.equal(baseline.state.lane_totals['player-a']?.right, 10);
  assert.equal(projected.state.lane_totals['player-a']?.right, 13);
  assert.equal(
    projected.state.lane_totals['player-a']!.right - baseline.state.lane_totals['player-a']!.right,
    3,
  );
});

test('lane preview includes potential damage in the opponent score change', () => {
  const state = createComplexState('player-a', 'player-b', deck('a'), deck('b'), 31415);
  state.turn = 4;
  state.lanes.find((lane) => lane.id === 'middle')!.factor = 'air_plus_two';
  const player = state.players.find((item) => item.userId === 'player-a')!;
  const opponent = state.players.find((item) => item.userId === 'player-b')!;
  const sprayer = player.deck[0]!;
  sprayer.elements = ['Air'];
  sprayer.basePower = 4;
  sprayer.currentPower = 4;
  player.hand = [sprayer.instanceId];

  const enemyCards = opponent.deck.slice(0, 2);
  const enemyCardIds = new Set(enemyCards.map((card) => card.instanceId));
  opponent.hand = opponent.hand.filter((instanceId) => !enemyCardIds.has(instanceId));
  enemyCards.forEach((card, slot) => {
    card.elements = [`Enemy-${slot}`];
    card.basePower = 10;
    card.currentPower = 10;
    card.lane = 'middle';
    card.slot = slot;
    card.revealed = true;
    state.board.push(card);
  });

  const baseline = previewComplexTurn(state, 'player-a', []);
  const projected = previewComplexTurn(state, 'player-a', [{
    instance_id: sprayer.instanceId,
    lane: 'middle',
    slot: 0,
  }]);

  assert.equal(baseline.state.lane_totals['player-b']?.middle, 20);
  assert.ok(
    (projected.state.lane_totals['player-b']?.middle ?? 0) < (baseline.state.lane_totals['player-b']?.middle ?? 0),
    'the projected opponent lane total should include Sprayer damage',
  );
});

test('final-turn preview keeps unrevealed opponent cards in Hidden Lane concealed', () => {
  const state = createComplexState('player-a', 'player-b', deck('a'), deck('b'), 67890);
  state.lanes[0]!.factor = 'hidden_lane';
  state.turn = state.turnLimit;
  const player = state.players.find((item) => item.userId === 'player-a')!;
  const opponent = state.players.find((item) => item.userId === 'player-b')!;
  const ownCard = player.deck.find((card) => !state.board.some((item) => item.instanceId === card.instanceId))!;
  const hiddenCard = opponent.deck[0]!;
  opponent.hand = opponent.hand.filter((id) => id !== hiddenCard.instanceId);
  hiddenCard.name = 'Secret opponent animal';
  hiddenCard.cardId = 'secret-opponent-card';
  hiddenCard.lane = 'left';
  hiddenCard.slot = 0;
  hiddenCard.revealed = false;
  state.board.push(hiddenCard);
  player.hand = [ownCard.instanceId];

  const preview = previewComplexTurn(state, 'player-a', [{
    instance_id: ownCard.instanceId,
    lane: 'left',
    slot: 0,
  }]);
  const projectedHiddenCard = preview.state.board.find((card) => card.instanceId === hiddenCard.instanceId);

  assert.ok(projectedHiddenCard);
  assert.equal(projectedHiddenCard.name, 'Hidden');
  assert.equal(projectedHiddenCard.cardId, 'hidden');
  assert.equal(projectedHiddenCard.abilityId, 'hidden');
  assert.equal(projectedHiddenCard.revealed, false);
  assert.equal(projectedHiddenCard.currentPower, 0);
  assert.equal(preview.state.phase, 'planning');
  assert.equal(preview.state.winner_user_id, null);
  assert.equal(
    preview.state.lane_totals['player-b']?.left,
    projectComplexState(state, 'player-a').lane_totals['player-b']?.left,
  );
  assert.deepEqual(preview.effects, []);
  assert.doesNotMatch(JSON.stringify(preview), /Secret opponent animal|secret-opponent-card/);

  const resolved = resolveComplexTurn(state, {
    'player-a': [{ instance_id: ownCard.instanceId, lane: 'left', slot: 0 }],
    'player-b': [],
  });
  assert.equal(resolved.board.find((card) => card.instanceId === hiddenCard.instanceId)?.revealed, true);
});

test('completed-match projection keeps unrevealed opponent cards masked', () => {
  const state = createComplexState('player-a', 'player-b', deck('a'), deck('b'), 24680);
  const opponent = state.players.find((item) => item.userId === 'player-b')!;
  const hiddenCard = opponent.deck[0]!;
  opponent.hand = opponent.hand.filter((id) => id !== hiddenCard.instanceId);
  hiddenCard.name = 'Siberian Cat';
  hiddenCard.cardId = 'siberian-cat';
  hiddenCard.abilityId = 'batesian_mimicry';
  hiddenCard.lane = 'middle';
  hiddenCard.slot = 2;
  hiddenCard.revealed = false;
  state.board.push(hiddenCard);
  state.phase = 'complete';

  const finalBoardCard = projectComplexState(state, 'player-a').board
    .find((card) => card.instanceId === hiddenCard.instanceId);

  assert.ok(finalBoardCard);
  assert.equal(finalBoardCard.name, 'Hidden');
  assert.equal(finalBoardCard.cardId, 'hidden');
  assert.equal(finalBoardCard.abilityId, 'hidden');
  assert.equal(finalBoardCard.revealed, false);
  assert.doesNotMatch(JSON.stringify(finalBoardCard), /Siberian Cat|siberian-cat|batesian_mimicry/);
});
