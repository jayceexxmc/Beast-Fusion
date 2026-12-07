import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actionsAvailable,
  createComplexState,
  resolveComplexTurn,
  validateComplexPlan,
  type ComplexCard,
  type ComplexCardInput,
  type ComplexGameState,
  type ComplexLaneId,
} from './complex-mode-engine';
import { buildComplexBotPlan, COMPLEX_BOT_USER_ID } from './complex-mode-bot';

function deck(prefix: string): ComplexCardInput[] {
  const rarities: ComplexCardInput['rarity'][] = [
    'common', 'common', 'common',
    'uncommon', 'uncommon', 'uncommon',
    'rare', 'rare', 'rare',
    'epic', 'epic', 'epic',
    'legendary', 'legendary',
    'mythical', 'mythical',
  ];
  return rarities.map((rarity, index) => ({
    cardId: `${prefix}-${index}`,
    name: `${prefix} card ${index}`,
    rarity,
    elements: ['Air', 'Water'],
    abilityId: 'protector',
    category: 'Animal',
  }));
}

function botState(seed: number, boss = false): ComplexGameState {
  const state = createComplexState(
    'human-player',
    COMPLEX_BOT_USER_ID,
    deck('human'),
    deck('bot'),
    seed,
    boss ? { ruleset: 'roguelite' } : {},
  );
  state.turn = 2;
  for (const lane of state.lanes) lane.factor = 'common_only';
  if (boss) {
    state.roguelite = {
      level: 30,
      boss: true,
      opponentName: 'Test Boss',
      playerUserId: 'human-player',
      playerRelics: [],
      botRelics: [],
    };
  }
  return state;
}

function botCard(state: ComplexGameState, cardId: string) {
  const bot = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;
  return bot.deck.find((card) => card.cardId === cardId)!;
}

function setBotHand(state: ComplexGameState, cards: readonly ComplexCard[]) {
  const bot = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;
  bot.hand = cards.map((card) => card.instanceId);
}

function addBoardCard(
  state: ComplexGameState,
  ownerId: string,
  cardId: string,
  lane: ComplexLaneId,
  slot: number,
  currentPower: number,
  overrides: Partial<ComplexCard> = {},
) {
  const player = state.players.find((entry) => entry.userId === ownerId)!;
  const card = player.deck.find((entry) => entry.cardId === cardId)!;
  player.hand = player.hand.filter((instanceId) => instanceId !== card.instanceId);
  Object.assign(card, {
    lane,
    slot,
    currentPower,
    revealed: true,
    revealedTurn: state.turn - 1,
    abilityTriggered: true,
    abilityActive: true,
    destroyed: false,
    staged: false,
    ...overrides,
  });
  state.board.push(card);
  return card;
}

test('Complex bot produces a legal turn plan within the action limit', () => {
  const state = createComplexState('human-player', COMPLEX_BOT_USER_ID, deck('human'), deck('bot'), 12345);
  const plan = buildComplexBotPlan(state);
  assert.ok(plan.length <= actionsAvailable(state.turn));
  assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);
});

test('Complex bot chooses the same legal plan for the same recorded state', () => {
  const state = createComplexState('human-player', COMPLEX_BOT_USER_ID, deck('human'), deck('bot'), 67890);
  const plan = buildComplexBotPlan(state);
  assert.deepEqual(buildComplexBotPlan(state), plan);
  assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);
});

test('Complex bot recognizes a first play into an empty Lowest Wins lane can win it', () => {
  const state = createComplexState('human-player', COMPLEX_BOT_USER_ID, deck('human'), deck('bot'), 24680);
  state.lanes[0].factor = 'lowest_wins';
  state.lanes[1].factor = 'common_only';
  state.lanes[2].factor = 'common_only';

  const plan = buildComplexBotPlan(state);

  assert.ok(plan.length > 0);
  assert.ok(plan.some((play) => play.lane === state.lanes[0].id));
  assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);
});

test('Complex bot chooses a specific revealed target for Nullifier', () => {
  const state = createComplexState('human-player', COMPLEX_BOT_USER_ID, deck('human'), deck('bot'), 13579);
  const human = state.players.find((player) => player.userId === 'human-player')!;
  const bot = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;
  const target = human.deck.find((card) => human.hand.includes(card.instanceId))!;
  human.hand = human.hand.filter((instanceId) => instanceId !== target.instanceId);
  target.lane = 'left';
  target.slot = 0;
  target.revealed = true;
  target.revealedTurn = state.turn;
  target.abilityActive = true;
  target.destroyed = false;
  state.board.push(target);

  const nullifier = bot.deck.find((card) => bot.hand.includes(card.instanceId))!;
  nullifier.abilityId = 'nullified';
  bot.hand = [nullifier.instanceId];

  const plan = buildComplexBotPlan(state);
  assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);
  assert.equal(plan[0]?.choices?.nullifier_target_instance_id, target.instanceId);
});

for (const mode of [
  { label: 'normal', boss: false },
  { label: 'Boss', boss: true },
]) {
  test(`${mode.label} Complex bot uses Vore on the allied Shove moved into its lane`, () => {
    const state = botState(421, mode.boss);
    if (!mode.boss) state.bonusActionsByPlayer = { [COMPLEX_BOT_USER_ID]: 1 };
    state.lanes[0].factor = 'vault';
    state.lanes[1].factor = 'common_only';
    state.lanes[2].factor = 'common_only';
    const shove = botCard(state, 'bot-0');
    const vore = botCard(state, 'bot-1');
    shove.abilityId = 'shove';
    shove.currentPower = 1;
    vore.abilityId = 'vore';
    vore.currentPower = 1;
    setBotHand(state, [shove, vore]);
    addBoardCard(state, 'human-player', 'human-0', 'left', 0, 1);
    addBoardCard(state, 'human-player', 'human-1', 'left', 1, 1);

    const plan = buildComplexBotPlan(state);

    assert.equal(plan.length, 2);
    assert.equal(plan[0]?.instance_id, shove.instanceId);
    assert.equal(plan[0]?.lane, 'left');
    assert.equal(plan[1]?.instance_id, vore.instanceId);
    assert.equal(plan[1]?.lane, 'middle', 'Vore should target the allied Shove moved into the middle lane');
    assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);

    const resolved = resolveComplexTurn(state, {
      'human-player': [],
      [COMPLEX_BOT_USER_ID]: plan,
    });
    assert.ok(resolved.destroyed.some((card) => card.instanceId === shove.instanceId));
    assert.ok(!resolved.destroyed.some((card) => card.cardId === 'human-0'));
    assert.ok(!resolved.destroyed.some((card) => card.cardId === 'human-1'));
  });

  test(`${mode.label} Complex bot chooses Vore lanes using allies, not enemies`, () => {
    const state = botState(422, mode.boss);
    const vore = botCard(state, 'bot-0');
    vore.abilityId = 'vore';
    setBotHand(state, [vore]);
    for (const [index, slot] of [0, 1, 2].entries()) {
      addBoardCard(state, COMPLEX_BOT_USER_ID, `bot-${index + 1}`, 'middle', slot, 10, { abilityId: 'none' });
    }
    for (const [index, slot] of [0, 1, 2, 3].entries()) {
      addBoardCard(state, 'human-player', `human-${index}`, 'left', slot, 20);
    }

    const plan = buildComplexBotPlan(state);

    assert.equal(plan.length, 1);
    assert.equal(plan[0]?.instance_id, vore.instanceId);
    assert.equal(plan[0]?.lane, 'middle', 'Vore should choose its own allied targets over a larger enemy group');
    assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);
  });

  test(`${mode.label} Complex bot accounts for a Resurrected ally as a Vore target`, () => {
    const state = botState(423, mode.boss);
    if (!mode.boss) state.bonusActionsByPlayer = { [COMPLEX_BOT_USER_ID]: 1 };
    state.lanes[0].factor = 'air_plus_two';
    state.lanes[1].factor = 'common_only';
    state.lanes[2].factor = 'no_abilities';
    const bot = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;
    const resurrect = botCard(state, 'bot-0');
    const vore = botCard(state, 'bot-1');
    resurrect.abilityId = 'resurrect';
    vore.abilityId = 'vore';
    setBotHand(state, [resurrect, vore]);
    const revived = botCard(state, 'bot-2');
    bot.discarded.push(revived.instanceId);
    Object.assign(revived, {
      lane: null,
      slot: null,
      currentPower: 100,
      revealed: false,
      abilityTriggered: false,
      destroyed: true,
      destroyedTurn: state.turn - 1,
    });
    state.destroyed.push(revived);
    addBoardCard(state, 'human-player', 'human-0', 'left', 0, 20);
    addBoardCard(state, 'human-player', 'human-1', 'middle', 0, 8);

    const plan = buildComplexBotPlan(state);

    assert.equal(plan.length, 2);
    assert.equal(plan[0]?.instance_id, resurrect.instanceId);
    assert.equal(plan[0]?.lane, 'left');
    assert.equal(plan[1]?.instance_id, vore.instanceId);
    assert.equal(plan[1]?.lane, 'left', 'Vore should see the allied card returned earlier in the turn');
    assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);
  });

  test(`${mode.label} Complex bot chooses Vore lanes with vulnerable allied targets`, () => {
    const state = botState(411, mode.boss);
    const vore = botCard(state, 'bot-0');
    vore.abilityId = 'vore';
    vore.currentPower = 2;
    setBotHand(state, [vore]);
    addBoardCard(state, COMPLEX_BOT_USER_ID, 'bot-1', 'left', 0, 30, { protected: true, abilityId: 'none' });
    addBoardCard(state, COMPLEX_BOT_USER_ID, 'bot-2', 'middle', 0, 5, { abilityId: 'none' });
    addBoardCard(state, 'human-player', 'human-0', 'right', 0, 40);

    const plan = buildComplexBotPlan(state);

    assert.equal(plan[0]?.lane, 'middle', 'Vore should ignore enemies and avoid protected allies');
    assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);
  });

  test(`${mode.label} Complex bot places Resurrect where its revived ally has room`, () => {
    const state = botState(412, mode.boss);
    const bot = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;
    const resurrect = botCard(state, 'bot-0');
    resurrect.abilityId = 'resurrect';
    resurrect.currentPower = 1;
    setBotHand(state, [resurrect]);
    for (const [index, slot] of [0, 1, 2].entries()) {
      addBoardCard(state, COMPLEX_BOT_USER_ID, `bot-${index + 1}`, 'left', slot, 1);
    }
    addBoardCard(state, COMPLEX_BOT_USER_ID, 'bot-4', 'middle', 0, 1);
    addBoardCard(state, COMPLEX_BOT_USER_ID, 'bot-5', 'middle', 1, 1);
    const revived = botCard(state, 'bot-6');
    bot.hand = bot.hand.filter((instanceId) => instanceId !== revived.instanceId);
    bot.discarded.push(revived.instanceId);
    Object.assign(revived, {
      lane: null,
      slot: null,
      currentPower: 18,
      revealed: false,
      abilityTriggered: false,
      destroyed: true,
      destroyedTurn: state.turn - 1,
    });
    state.destroyed.push(revived);

    const plan = buildComplexBotPlan(state);

    assert.equal(plan[0]?.lane, 'middle', 'Resurrect needs a second open slot after the source card');
    assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);
  });

  test(`${mode.label} Complex bot places Shove where cards can move right`, () => {
    const state = botState(413, mode.boss);
    const bot = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;
    const shove = botCard(state, 'bot-0');
    shove.abilityId = 'shove';
    shove.currentPower = 1;
    setBotHand(state, [shove]);
    const right = state.lanes.find((lane) => lane.id === 'right')!;
    right.slotsByPlayer[COMPLEX_BOT_USER_ID] = 1;
    right.slotsByPlayer['human-player'] = 1;
    addBoardCard(state, 'human-player', 'human-0', 'left', 0, 5);
    addBoardCard(state, 'human-player', 'human-1', 'middle', 0, 12);
    addBoardCard(state, 'human-player', 'human-2', 'right', 0, 3);
    addBoardCard(state, COMPLEX_BOT_USER_ID, 'bot-1', 'right', 0, 3);

    const plan = buildComplexBotPlan(state);

    assert.equal(plan[0]?.lane, 'left', 'Shove should avoid the middle lane when both right-side slots are full');
    assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);
  });

  test(`${mode.label} Complex bot reserves Execution for a valuable next play`, () => {
    const state = botState(414, mode.boss);
    state.turn = 1;
    for (const lane of state.lanes) lane.factor = 'double_negative';
    const execution = botCard(state, 'bot-0');
    const oneOfOne = botCard(state, 'bot-1');
    const mythical = botCard(state, 'bot-14');
    execution.abilityId = 'execution';
    execution.rarity = 'common';
    execution.currentPower = 1;
    oneOfOne.rarity = 'one_of_one';
    oneOfOne.category = 'Fakimal';
    oneOfOne.currentPower = 1;
    mythical.rarity = 'mythical';
    mythical.currentPower = 1;
    setBotHand(state, [execution, oneOfOne, mythical]);

    const plan = buildComplexBotPlan(state);

    assert.deepEqual(plan.map((play) =>
      state.players[1].deck.find((card) => card.instanceId === play.instance_id)?.cardId,
    ), ['bot-0', 'bot-14']);
    assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);
  });
}

test('Complex bot does not play into Fenced Off', () => {
  const state = createComplexState('human-player', COMPLEX_BOT_USER_ID, deck('human'), deck('bot'), 97531);
  state.lanes[0].factor = 'fenced_off';

  const plan = buildComplexBotPlan(state);

  assert.ok(plan.every((play) => play.lane !== state.lanes[0].id));
  assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);
});

test('Roguelite Boss bot cannot play into Lane Lock except with Phase', () => {
  const state = createComplexState('human-player', COMPLEX_BOT_USER_ID, deck('human'), deck('bot'), 86420);
  const bot = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;
  const handCards = bot.deck.filter((card) => bot.hand.includes(card.instanceId));
  handCards[0]!.abilityId = 'sting';
  handCards[1]!.abilityId = 'phase';
  const lockedLane = state.lanes[0]!.id;
  state.roguelite = {
    level: 30,
    boss: true,
    opponentName: 'Test Boss',
    playerUserId: 'human-player',
    playerRelics: [],
    botRelics: [],
    lockedLane,
  };

  assert.ok(validateComplexPlan(state, COMPLEX_BOT_USER_ID, [
    { instance_id: handCards[0]!.instanceId, lane: lockedLane, slot: 0 },
  ]).some((issue) => issue.includes('Lane Lock prevents playing cards')));
  assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, [
    { instance_id: handCards[1]!.instanceId, lane: lockedLane, slot: 0 },
  ]), []);

  const plan = buildComplexBotPlan(state);
  assert.ok(plan.length > 0, 'Boss should still plan cards into other lanes');
  assert.ok(plan.every((play) => play.lane !== lockedLane
    || bot.deck.find((card) => card.instanceId === play.instance_id)?.abilityId === 'phase'));
  assert.deepEqual(validateComplexPlan(state, COMPLEX_BOT_USER_ID, plan), []);
});

test('Complex bot plan resolves with the server game engine', () => {
  const state = createComplexState('human-player', COMPLEX_BOT_USER_ID, deck('human'), deck('bot'), 54321);
  const botPlan = buildComplexBotPlan(state);
  const resolved = resolveComplexTurn(state, {
    'human-player': [],
    [COMPLEX_BOT_USER_ID]: botPlan,
  });
  assert.ok(resolved.turn > state.turn || resolved.phase === 'complete');
});
