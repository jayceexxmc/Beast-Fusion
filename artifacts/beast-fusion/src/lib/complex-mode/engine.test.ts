import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createComplexState,
  projectComplexState,
  resolveComplexTurn,
  validateComplexPlan,
  type ComplexCardInput,
} from '@workspace/game-engines';
import {
  actionsAvailable,
  compareComplexLanePower,
  complexTurnLimit,
  createComplexMatch,
  decideComplexMatch,
  rollComplexPower,
  validateComplexDeck,
  type ComplexCardDefinition,
  type ComplexRarity,
} from './engine';
import { COMPLEX_ABILITIES, COMPLEX_LANE_FACTORS, FAKIMAL_ABILITIES, complexPowerPotentialLabel } from './rules';

const nextRandom = (values: number[]) => {
  let index = 0;
  return () => values[index++ % values.length];
};

test('Complex Mode deck power potential uses rarity D4 counts', () => {
  assert.equal(complexPowerPotentialLabel('common'), '1D4 (4 Max)');
  assert.equal(complexPowerPotentialLabel('mythical'), '6D4 (24 Max)');
});

test('No Entry displays as Rough Entry', () => {
  assert.equal(COMPLEX_LANE_FACTORS.find((factor) => factor.id === 'no_entry')?.name, 'Rough Entry');
});

function deckFor(player: string): ComplexCardDefinition[] {
  const rarities: ComplexRarity[] = [
    'common', 'common', 'common',
    'uncommon', 'uncommon', 'uncommon',
    'rare', 'rare', 'rare',
    'epic', 'epic', 'epic',
    'legendary', 'legendary',
    'mythical', 'mythical',
  ];
  return Array.from({ length: 16 }, (_, index) => ({
    cardId: `${player}-card-${index}`,
    name: `${player} card ${index}`,
    rarity: rarities[index],
    elements: ['Water'],
    abilityId: 'herd',
    category: 'Animal',
  }));
}

test('the data-driven roster includes every ability and lane factor in the spec', () => {
  assert.equal(COMPLEX_ABILITIES.length, 90);
  assert.equal(new Set(COMPLEX_ABILITIES.map((ability) => ability.id)).size, 90);
  assert.equal(COMPLEX_ABILITIES.some((ability) => ability.id === 'scavenger'), false);
  assert.equal(COMPLEX_ABILITIES.some((ability) => ability.id === 'scavenge'), true);
  assert.equal(COMPLEX_ABILITIES.some((ability) => ability.id === 'freeze'), false);
  assert.equal(FAKIMAL_ABILITIES.length, 16);
  assert.equal(FAKIMAL_ABILITIES.some((ability) => ability.id === 'nip_the_bud'), true);
  assert.equal(FAKIMAL_ABILITIES.find((ability) => ability.id === 'comet_strike')?.fakimalOnly, true);
  assert.equal(COMPLEX_LANE_FACTORS.length, 43);
  assert.equal(new Set(COMPLEX_LANE_FACTORS.map((factor) => factor.id)).size, 43);
  assert.equal(COMPLEX_ABILITIES.find((ability) => ability.id === 'mimicry')?.deckLimit, undefined);
  assert.equal(COMPLEX_ABILITIES.find((ability) => ability.id === 'mimicry')?.laneLimit, 1);
  assert.equal(COMPLEX_ABILITIES.find((ability) => ability.id === 'heavy')?.laneLimit, 1);
  assert.equal(COMPLEX_ABILITIES.find((ability) => ability.id === 'zombificate')?.deckLimit, 1);
  assert.equal(COMPLEX_ABILITIES.find((ability) => ability.id === 'eco_builder')?.deckLimit, undefined);
  assert.equal(COMPLEX_ABILITIES.find((ability) => ability.id === 'geyser')?.deckLimit, 2);
  assert.equal(COMPLEX_ABILITIES.find((ability) => ability.id === 'consumer')?.deckLimit, 1);
  assert.equal(COMPLEX_ABILITIES.find((ability) => ability.id === 'mirage')?.deckLimit, 1);
  assert.equal(COMPLEX_ABILITIES.find((ability) => ability.id === 'rally')?.deckLimit, 2);
  assert.equal(FAKIMAL_ABILITIES.find((ability) => ability.id === 'freeze')?.fakimalOnly, true);
});

test('Rally continuously adds 3 Power per active source to allied cards with no ability on the field', () => {
  const firstDeck = deckFor('first').map((card, index) => ({
    ...card,
    abilityId: (index < 2 ? 'rally' : 'none') as ComplexCardInput['abilityId'],
  }));
  const secondDeck = deckFor('second').map((card) => ({ ...card, abilityId: 'none' }));
  const state = createComplexState('first', 'second', firstDeck, secondDeck, 9381);
  state.lanes[0].factor = 'per_turn_plus_one';
  const rallyCards = state.players[0].deck.filter((card) => card.abilityId === 'rally');
  const ally = state.players[0].deck.find((card) => card.abilityId === 'none')!;
  const opponent = state.players[1].deck[0];
  ally.elements = ['Air'];
  for (const [card, owner, slot] of [
    [rallyCards[0], 'first', 0],
    [rallyCards[1], 'first', 1],
    [ally, 'first', 2],
    [opponent, 'second', 0],
  ] as const) {
    card.lane = card === ally ? 'right' : 'left';
    card.ownerId = owner;
    card.slot = slot;
    card.revealed = true;
    const player = state.players.find((candidate) => candidate.userId === owner)!;
    player.hand = player.hand.filter((id) => id !== card.instanceId);
    state.board.push(card);
  }

  const projectPower = () => new Map(
    projectComplexState(state, 'first').board.map((card) => [card.instanceId, card.currentPower]),
  );
  const rallyPower = rallyCards[0].currentPower;
  const allyPower = ally.currentPower;
  const opponentPower = opponent.currentPower;
  ally.revealed = false;
  let powers = projectPower();
  assert.equal(powers.get(ally.instanceId), allyPower + 6);
  assert.equal(powers.get(opponent.instanceId), opponentPower);

  rallyCards[1].destroyed = true;
  powers = projectPower();
  assert.equal(powers.get(ally.instanceId), allyPower + 3);

  state.lanes.find((lane) => lane.id === 'left')!.factor = 'no_abilities';
  powers = projectPower();
  assert.equal(powers.get(ally.instanceId), allyPower);

  rallyCards[0].abilityActive = false;
  powers = projectPower();
  assert.equal(powers.get(ally.instanceId), allyPower);
  assert.equal(powers.get(rallyCards[0].instanceId), rallyPower);

  const threeRallyDeck = firstDeck.map((card, index) => ({
    ...card,
    abilityId: (index < 3 ? 'rally' : 'none') as ComplexCardInput['abilityId'],
  }));
  assert.throws(
    () => createComplexState('first', 'second', threeRallyDeck, secondDeck, 9381),
    /rally is limited to 2 per deck/i,
  );
});

test('deck validation enforces only the specified size, rarity, element, and ability rules', () => {
  const deck = deckFor('player');
  assert.deepEqual(validateComplexDeck(deck), []);
  assert.match(validateComplexDeck(deck.slice(1))[0], /exactly 16/);
  const threeMythics = deck.map((card, index) => index === 13 ? { ...card, rarity: 'mythical' as const } : card);
  assert(validateComplexDeck(threeMythics).some((issue) => issue.includes('at most 2 Mythical cards')));

  const fourInOneTier = deck.map((card, index) => ({
    ...card,
    rarity: index < 4 ? 'common' as const : card.rarity === 'common' ? 'uncommon' as const : card.rarity,
  }));
  assert.deepEqual(validateComplexDeck(fourInOneTier), []);
  const twoFourTiers = deck.map((card, index) => ({
    ...card,
    rarity: index < 4 ? 'common' as const
      : index < 8 ? 'uncommon' as const
        : card.rarity === 'common' || card.rarity === 'uncommon' ? 'rare' as const : card.rarity,
  }));
  assert(validateComplexDeck(twoFourTiers).some((issue) => issue.includes('up to four')));
  const oneTriplePerTier = deck.map((card, index) => {
    const firstAtRarity = index === 0 || index === 3 || index === 6 || index === 9 || index === 12 || index === 14;
    return firstAtRarity ? { ...card, category: 'Fusion' as const, elements: ['Air', 'Water', 'Earth'] } : card;
  });
  assert.deepEqual(validateComplexDeck(oneTriplePerTier), []);
  const twoCommonTriples = oneTriplePerTier.map((card, index) => index === 1
    ? { ...card, category: 'Fusion' as const, elements: ['Air', 'Water', 'Earth'] }
    : card);
  assert(validateComplexDeck(twoCommonTriples).some((issue) => issue.includes('Only one triple-element Fusion')));
  const multipleMimicryDeck = deck.map((card, index) => ({ ...card, abilityId: index < 2 ? 'mimicry' as const : 'herd' as const }));
  assert.deepEqual(validateComplexDeck(multipleMimicryDeck), []);
  const threeGeysersDeck = deck.map((card, index) => ({ ...card, abilityId: index < 3 ? 'geyser' as const : 'herd' as const }));
  assert(validateComplexDeck(threeGeysersDeck).some((issue) => issue.includes('Geyser is limited')));
  const limitedConsumerDeck = deck.map((card, index) => ({ ...card, abilityId: index < 2 ? 'consumer' as const : 'herd' as const }));
  assert(validateComplexDeck(limitedConsumerDeck).some((issue) => issue.includes('Consumer is limited')));
  const threeRallyDeck = deck.map((card, index) => ({ ...card, abilityId: index < 3 ? 'rally' as const : 'herd' as const }));
  assert(validateComplexDeck(threeRallyDeck).some((issue) => issue.includes('Rally is limited to 2')));
  assert.deepEqual(validateComplexDeck(deck.map((card, index) => ({ ...card, abilityId: index < 3 ? 'none' as const : 'herd' as const }))), []);
  const duplicateCardDeck = deck.map((card, index) => index === 15 ? { ...card, cardId: deck[0].cardId } : card);
  assert(validateComplexDeck(duplicateCardDeck).some((issue) => issue.includes('cannot contain duplicate cards')));
  assert.deepEqual(validateComplexDeck(deck.map((card) => ({ ...card, elements: [] }))).length, 16);
});

test('rarity dice produce and retain exact match power rolls', () => {
  assert.deepEqual(rollComplexPower('common', nextRandom([0])), { power: 1, rolls: [1] });
  assert.deepEqual(rollComplexPower('uncommon', nextRandom([0, 0.999])), { power: 5, rolls: [1, 4] });
  assert.deepEqual(rollComplexPower('mythical', nextRandom([0.75])), { power: 24, rolls: [4, 4, 4, 4, 4, 4] });
  assert.deepEqual(rollComplexPower('one_of_one', nextRandom([0, 0.999, 0.999, 0.999])), { power: 12, rolls: [4, 4, 4] });
  assert.equal(rollComplexPower('one_of_one', nextRandom([0.999, 0.999])).rolls.length, 6);
});

test('Fusion Bonuses are added to the power roll once and remain attached to each Fusion', () => {
  const firstDeck = deckFor('bonus-a').map((card, index) => index === 0
    ? { ...card, category: 'Fusion' as const, fusionBonus: 5 }
    : card);
  const secondDeck = deckFor('bonus-b').map((card, index) => index === 0
    ? { ...card, category: 'Fusion' as const, fusionBonus: 2 }
    : card);
  const match = createComplexMatch(
    [{ playerId: 'bonus-a', deck: firstDeck }, { playerId: 'bonus-b', deck: secondDeck }],
    ['overcrowded', 'lowest_wins', 'common_only'],
    'bonus-a',
    () => 0,
  );

  for (const [playerId, cardId, expectedBonus] of [
    ['bonus-a', 'bonus-a-card-0', 5],
    ['bonus-b', 'bonus-b-card-0', 2],
  ] as const) {
    const card = match.players.find((player) => player.playerId === playerId)!.deck.find((item) => item.cardId === cardId)!;
    assert.equal(card.fusionBonus, expectedBonus);
    assert.equal(card.basePower, card.powerRolls.reduce((sum, roll) => sum + roll, 0) + expectedBonus);
    assert.equal(card.currentPower, card.basePower);
  }
});

test('1/1 Fakimals stay outside standard rarity limits and roll 3–6D4', () => {
  const fakimalAbilities: ComplexCardDefinition['abilityId'][] = [
    'freeze',
    ...COMPLEX_ABILITIES.map((ability) => ability.id).filter((ability) => ability !== 'freeze').slice(0, 15),
  ];
  const deck = deckFor('player').map((card, index) => ({
    ...card,
    category: 'Fakimal' as const,
    rarity: 'one_of_one' as const,
    abilityId: fakimalAbilities[index],
  }));
  assert.deepEqual(validateComplexDeck(deck), []);
  assert.equal(deck.filter((card) => card.rarity === 'one_of_one').length, 16);
  assert.equal(complexPowerPotentialLabel('one_of_one'), 'Random 3–6D4 (12–24 Max)');
  const wrongCategory = deck.map((card, index) => index === 0 ? { ...card, category: 'Animal' as const } : card);
  assert(validateComplexDeck(wrongCategory).some((issue) => issue.includes('rarity')));
  const misplacedAbility = deck.map((card, index) => index === 0 ? { ...card, category: 'Animal' as const, rarity: 'common' as const } : card);
  assert(validateComplexDeck(misplacedAbility).some((issue) => issue.includes('reserved for Fakimals')));
});

test('match setup shuffles, rolls once, deals four, and initializes lane slots', () => {
  const setup = createComplexMatch(
    [{ playerId: 'a', deck: deckFor('a') }, { playerId: 'b', deck: deckFor('b') }],
    ['overcrowded', 'lowest_wins', 'common_only'],
    'b',
    nextRandom([0]),
  );
  assert.equal(setup.phase, 'ready');
  assert.equal(setup.turn, 0);
  assert.equal(setup.firstRevealPlayerId, 'b');
  assert.deepEqual(setup.players.map((player) => player.handInstanceIds.length), [4, 4]);
  assert.deepEqual(setup.players.map((player) => player.drawPileInstanceIds.length), [12, 12]);
  assert.deepEqual(setup.lanes.map((lane) => lane.slotsByPlayer.a), [5, 4, 4]);
  assert(setup.players.every((player) => player.deck.every((card) => card.basePower === card.powerRolls.length && card.currentPower === card.basePower)));
});

test('five-turn and seven-turn factors resolve separately and flag their unspecified collision', () => {
  assert.deepEqual(complexTurnLimit(['only_five_turns', 'common_only', 'vault']), { limit: 5, conflict: false });
  assert.deepEqual(complexTurnLimit(['turn_seven', 'common_only', 'vault']), { limit: 7, conflict: false });
  assert.deepEqual(complexTurnLimit(['only_five_turns', 'turn_seven', 'vault']), { limit: null, conflict: true });
  assert.deepEqual(complexTurnLimit(['common_only', 'vault', 'no_play']), { limit: 6, conflict: false });
});

test('turn action limits give Turns 1–3 the requested action counts', () => {
  assert.equal(actionsAvailable(1), 2);
  assert.equal(actionsAvailable(2), 1);
  assert.equal(actionsAvailable(3), 1);
  assert.equal(actionsAvailable(4), 2);
  assert.equal(actionsAvailable(6), 2);
  assert.equal(actionsAvailable(7), 3);
  assert.equal(actionsAvailable(1, true), 3);
  assert.equal(compareComplexLanePower(2, 3, 'common_only').winner, 'second');
  assert.equal(compareComplexLanePower(2, 3, 'lowest_wins').winner, 'first');
  assert.equal(compareComplexLanePower(-1, -1, 'lowest_wins').winner, 'tie');
  assert.equal(compareComplexLanePower(0, 0, 'lowest_wins', 0, 0).winner, 'tie');
  assert.equal(compareComplexLanePower(16, 0, 'lowest_wins', 1, 0).winner, 'first');
  assert.equal(compareComplexLanePower(0, 16, 'lowest_wins', 0, 1).winner, 'second');
  assert.equal(compareComplexLanePower(8, 8, 'lowest_wins', 1, 1).winner, 'tie');
  assert.equal(compareComplexLanePower(100, 1, 'stampede', 2, 1).winner, 'first');
  assert.equal(compareComplexLanePower(100, 1, 'stampede', 1, 2).winner, 'second');
  assert.equal(compareComplexLanePower(1, 100, 'stampede', 2, 2).winner, 'tie');
});

test('a Pronking move frees its source slot for a card and resolution keeps both placements', () => {
  const rarities: ComplexCardInput['rarity'][] = [
    'common', 'common', 'common',
    'uncommon', 'uncommon', 'uncommon',
    'rare', 'rare', 'rare',
    'epic', 'epic', 'epic',
    'legendary', 'legendary',
    'mythical', 'mythical',
  ];
  const deck = (prefix: string): ComplexCardInput[] => Array.from({ length: 16 }, (_, index) => ({
    cardId: `${prefix}-${index}`,
    name: `${prefix} card ${index + 1}`,
    rarity: rarities[index],
    elements: ['Earth'],
    abilityId: 'sprayer',
    category: 'Animal',
  }));
  const state = createComplexState('me', 'rival', deck('me'), deck('rival'), 771);
  for (const [index, factor] of ['earth_plus_two', 'water_plus_two', 'air_plus_two'].entries()) {
    state.lanes[index].factor = factor as typeof state.lanes[number]['factor'];
  }
  const player = state.players.find((entry) => entry.userId === 'me')!;
  const pronkingId = player.drawPile.shift()!;
  const pronking = player.deck.find((card) => card.instanceId === pronkingId)!;
  pronking.abilityId = 'pronking';
  pronking.lane = 'left';
  pronking.slot = 0;
  pronking.revealed = true;
  state.board.push(pronking);

  const replacementId = player.hand[0];
  const plan = [
    { action: 'move' as const, instance_id: pronking.instanceId, lane: 'middle' as const, slot: 0 },
    { instance_id: replacementId, lane: 'left' as const, slot: 0 },
  ];

  assert.deepEqual(validateComplexPlan(state, 'me', plan), []);
  const resolved = resolveComplexTurn(state, { me: plan, rival: [] });
  const moved = resolved.board.find((card) => card.instanceId === pronking.instanceId)!;
  const replacement = resolved.board.find((card) => card.instanceId === replacementId)!;
  assert.deepEqual({ lane: moved.lane, slot: moved.slot }, { lane: 'middle', slot: 0 });
  assert.deepEqual({ lane: replacement.lane, slot: replacement.slot }, { lane: 'left', slot: 0 });
});

test('match uses lane majority, then combined differential, and preserves true ties', () => {
  const lanes = [
    compareComplexLanePower(10, 5, 'common_only'),
    compareComplexLanePower(2, 8, 'common_only'),
    compareComplexLanePower(3, 4, 'common_only'),
  ];
  assert.equal(decideComplexMatch(lanes).winner, 'second');
  assert.equal(decideComplexMatch(lanes).decidedBy, 'lanes');

  const oneEachAndTie = [
    compareComplexLanePower(12, 5, 'common_only'),
    compareComplexLanePower(2, 8, 'common_only'),
    compareComplexLanePower(4, 4, 'common_only'),
  ];
  assert.equal(decideComplexMatch(oneEachAndTie).winner, 'first');
  assert.equal(decideComplexMatch(oneEachAndTie).decidedBy, 'combined_power');

  const trueTie = [
    compareComplexLanePower(4, 4, 'common_only'),
    compareComplexLanePower(2, 2, 'lowest_wins'),
    compareComplexLanePower(0, 0, 'common_only'),
  ];
  assert.equal(decideComplexMatch(trueTie).winner, 'tie');
  assert.equal(decideComplexMatch(trueTie).decidedBy, 'true_tie');
});
