import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMPLEX_BOT_GENERIC_LINES,
  complexBotDialogueForStep,
  complexBotOpeningDialogue,
  complexBotOutcomeDialogue,
} from './bot-dialogue';

const ids = { selfId: 'player', botId: 'bot' };
const fixedRandom = () => 0;
const card = (instanceId: string, ownerId: string, abilityId = 'none') => ({
  instanceId, ownerId, abilityId, lane: 'left', abilityActive: true, revealed: true,
});
const makeStep = (extra: Record<string, unknown> = {}) => ({
  kind: 'play' as const,
  actor_is_self: true as boolean | null,
  board: [card('own-card', ids.selfId), card('bot-card', ids.botId, 'blast')],
  lanes: [{ id: 'left', factor: 'water_plus_two' }],
  lane_totals: { player: { left: 3 }, bot: { left: 2 } },
  power_changes: [],
  ...extra,
});

test('bot dialogue has friendly openings, varied outcomes, and 100 unique generic lines', () => {
  assert.equal(complexBotOpeningDialogue(fixedRandom).text, 'Good luck!');
  assert.equal(complexBotOutcomeDialogue('bot_lost', fixedRandom).text, 'Well played! You earned that one.');
  assert.equal(complexBotOutcomeDialogue('bot_won', fixedRandom).kind, 'bot_won');
  assert.equal(complexBotOutcomeDialogue('draw', fixedRandom).kind, 'draw');
  assert.equal(COMPLEX_BOT_GENERIC_LINES.length, 100);
  assert.equal(new Set(COMPLEX_BOT_GENERIC_LINES).size, 100);
});

test('Roguelite bosses use distinct grand-arena dialogue and speech styling', () => {
  const opening = complexBotOpeningDialogue(fixedRandom, true);
  assert.equal(opening.boss, true);
  assert.match(opening.text, /trial|arena|crown/i);

  const powerLoss = complexBotDialogueForStep(makeStep({
    power_changes: [{ instanceId: 'bot-card', amount: -3 }],
  }), { ...ids, previousLaneTotals: {}, random: fixedRandom, boss: true });
  assert.equal(powerLoss?.boss, true);
  assert.match(powerLoss?.text ?? '', /armor|challenger|storm/i);

  const defeat = complexBotOutcomeDialogue('bot_lost', fixedRandom, true);
  assert.equal(defeat.boss, true);
  assert.match(defeat.text, /trial|crown|arena/i);
});

test('bot reacts to its own Power loss and to its effects reducing player Power', () => {
  const botLoss = complexBotDialogueForStep(makeStep({
    power_changes: [{ instanceId: 'bot-card', amount: -3 }],
  }), { ...ids, previousLaneTotals: {}, random: fixedRandom });
  assert.deepEqual(botLoss, { kind: 'power_lost', text: 'Grrr!' });

  const botAttack = complexBotDialogueForStep(makeStep({
    actor_is_self: false,
    power_changes: [{ instanceId: 'own-card', amount: -2 }],
  }), { ...ids, previousLaneTotals: {}, random: fixedRandom });
  assert.deepEqual(botAttack, { kind: 'power_reduced_player', text: 'Take this!' });
});

test('turn-end effects are attributed only to a visible bot ability source', () => {
  const step = makeStep({
    kind: 'turn_end',
    actor_is_self: null,
    power_changes: [{ instanceId: 'own-card', amount: -1, sources: [{ sourceId: 'blast', amount: -1 }] }],
  });
  assert.equal(complexBotDialogueForStep(step, {
    ...ids, previousLaneTotals: {}, random: fixedRandom,
  })?.kind, 'power_reduced_player');

  const hiddenSource = makeStep({
    kind: 'turn_end',
    actor_is_self: null,
    power_changes: [{ instanceId: 'own-card', amount: -1, sources: [{ sourceId: 'hidden_effect', amount: -1 }] }],
  });
  assert.equal(complexBotDialogueForStep(hiddenSource, {
    ...ids, previousLaneTotals: hiddenSource.lane_totals, random: fixedRandom, genericChance: 0,
  }), null);
});

test('bot card destruction, lane changes, and mixed lane turns receive the requested reactions', () => {
  assert.equal(complexBotDialogueForStep(makeStep({
    actor_is_self: false,
    destroyed_self_card: true,
  }), { ...ids, previousLaneTotals: {}, random: fixedRandom })?.kind, 'card_destroyed');

  const previous = { player: { left: 5, middle: 2 }, bot: { left: 6, middle: 1 } };
  const laneStep = makeStep({
    kind: 'turn_end',
    lane_totals: { player: { left: 8, middle: 2 }, bot: { left: 7, middle: 1 } },
  });
  assert.equal(complexBotDialogueForStep(laneStep, {
    ...ids, previousLaneTotals: previous, random: fixedRandom,
  })?.kind, 'lane_lost');

  const laneLead = makeStep({
    kind: 'turn_end',
    lane_totals: { player: { left: 5 }, bot: { left: 7 } },
  });
  assert.equal(complexBotDialogueForStep(laneLead, {
    ...ids,
    previousLaneTotals: { player: { left: 5 }, bot: { left: 4 } },
    random: fixedRandom,
  })?.kind, 'lane_lead');

  const mixed = makeStep({
    kind: 'turn_end',
    lanes: [{ id: 'left', factor: 'water_plus_two' }, { id: 'middle', factor: 'air_plus_two' }],
    lane_totals: { player: { left: 8, middle: 2 }, bot: { left: 7, middle: 4 } },
  });
  assert.equal(complexBotDialogueForStep(mixed, {
    ...ids, previousLaneTotals: previous, random: fixedRandom,
  })?.text, COMPLEX_BOT_GENERIC_LINES[0]);
});

test('lane reactions respect Lowest Wins and generic chatter can be silenced', () => {
  const lowestWins = makeStep({
    kind: 'turn_end',
    lanes: [{ id: 'left', factor: 'lowest_wins' }],
    lane_totals: { player: { left: 8 }, bot: { left: 4 } },
  });
  assert.equal(complexBotDialogueForStep(lowestWins, {
    ...ids,
    previousLaneTotals: { player: { left: 5 }, bot: { left: 6 } },
    random: fixedRandom,
  })?.kind, 'lane_lead');

  const emptyToOccupied = makeStep({
    kind: 'turn_end',
    board: [card('bot-card', ids.botId)],
    lanes: [{ id: 'left', factor: 'lowest_wins' }],
    lane_totals: { player: { left: 0 }, bot: { left: 16 } },
  });
  assert.equal(complexBotDialogueForStep(emptyToOccupied, {
    ...ids,
    previousLaneTotals: { player: { left: 0 }, bot: { left: 0 } },
    previousBoard: [],
    random: fixedRandom,
  })?.kind, 'lane_lead');

  const quietTurn = makeStep({ kind: 'turn_end' });
  assert.equal(complexBotDialogueForStep(quietTurn, {
    ...ids, previousLaneTotals: quietTurn.lane_totals, random: fixedRandom, genericChance: 0,
  }), null);
  assert.equal(complexBotDialogueForStep(makeStep({ kind: 'stage' }), {
    ...ids, previousLaneTotals: {}, random: fixedRandom, genericChance: 1,
  }), null);
});
