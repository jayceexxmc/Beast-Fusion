import assert from 'node:assert/strict';
import test from 'node:test';
import type { TrophyWarsBoardState, TrophyWarsPiece } from './trophy-wars-engine';
import {
  trophyWarsBotMovedPieces,
  trophyWarsBotReplayAttacks,
  trophyWarsFinalDefeatSpinnerAttack,
  trophyWarsPlayerSpinnerAttacks,
  trophyWarsVisibleSpinnerAttacks,
} from './trophy-wars-bot-replay';

function piece(id: string): TrophyWarsPiece {
  return {
    id,
    side: id.startsWith('bot') ? 'north' : 'south',
    trophy_id: `trophy-${id}`,
    trophy_name: id,
    image_url: `${id}.png`,
    form: 'standard',
    class: 'defender',
    node_id: null,
    hp: 0,
    max_hp: 2,
    damage_bonus: 0,
    movement_bonus: 0,
    hit_bonus: 0,
    counter_bonus: 0,
    knockouts: 0,
  };
}

function state(overrides: Partial<TrophyWarsBoardState> = {}): TrophyWarsBoardState {
  return {
    nodes: [],
    edges: [],
    pieces: [piece('bot-a'), piece('player-a'), piece('player-b')],
    powerups: [],
    base_hp: { north: 3, south: 2 },
    active_side: 'south',
    turn_number: 3,
    moves_used: 0,
    attack_used: false,
    turn_expires_at: null,
    winner: null,
    ...overrides,
  };
}

test('bot attack playback preserves attack order and resolves defeated trophies from final state', () => {
  const result = trophyWarsBotReplayAttacks(state({
    bot_attack_events: [
      {
        event_id: 'attack-1',
        kind: 'trophy_attack',
        attacker_id: 'bot-a',
        target_id: 'player-a',
        attacker_outcome: 'hit',
        target_outcome: 'miss',
        attacker_damage: 0,
        target_damage: 1,
        target_knocked_out: true,
        attacker_odds: { hit: 25, miss: 45, protect: 20, counter: 10 },
      },
      {
        event_id: 'attack-2',
        kind: 'base_attack',
        attacker_id: 'bot-a',
        base_side: 'south',
        attacker_outcome: 'miss',
        attacker_odds: { hit: 25, miss: 45, protect: 20, counter: 10 },
      },
    ],
  }));

  assert.deepEqual(result.map((entry) => entry.event.event_id), ['attack-1', 'attack-2']);
  assert.equal(result[0]?.attacker.image_url, 'bot-a.png');
  assert.equal(result[0]?.defender?.id, 'player-a');
  assert.equal(result[0]?.defender?.hp, 0);
  assert.equal(result[1]?.defender, null);
});

test('bot movement is detected separately from player movement', () => {
  const botPiece = { ...piece('bot-a'), node_id: 'north-start', hp: 1 };
  const playerPiece = { ...piece('player-a'), node_id: 'south-start', hp: 2 };
  const previous = state({ pieces: [botPiece, playerPiece] });
  const botMoved = state({
    pieces: [{ ...botPiece, node_id: 'north-next' }, playerPiece],
  });
  const playerMoved = state({
    pieces: [botPiece, { ...playerPiece, node_id: 'south-next' }],
  });

  assert.equal(trophyWarsBotMovedPieces(previous, botMoved), true);
  assert.equal(trophyWarsBotMovedPieces(previous, playerMoved), false);
});

test('bot attack playback resolves Forest Bear targets without requiring a trophy piece', () => {
  const result = trophyWarsBotReplayAttacks(state({
    bot_attack_events: [{
      event_id: 'bear-1',
      kind: 'trophy_attacks_forest_bear',
      attacker_id: 'bot-a',
      target_id: 'forest_bear',
      attacker_outcome: 'hit',
      target_damage: 1,
      attacker_odds: { hit: 25, miss: 45, protect: 20, counter: 10 },
    }],
    forest_bear: {
      id: 'forest_bear',
      trophy_id: null,
      trophy_name: 'Grizzly Bear',
      image_url: 'bear.png',
      node_id: null,
      hp: 0,
      max_hp: 1,
      active: false,
    },
  }));

  assert.equal(result[0]?.forestBear?.trophy_name, 'Grizzly Bear');
  assert.equal(result[0]?.defender, null);
});

test('bot replay skips events whose attacker is missing from the board', () => {
  assert.deepEqual(trophyWarsBotReplayAttacks(state({
    bot_attack_events: [{
      event_id: 'missing',
      kind: 'base_attack',
      attacker_id: 'missing-piece',
      base_side: 'south',
      attacker_outcome: 'hit',
    }],
  })), []);
});

test('spinner replay only shows the local player’s south-side trophies', () => {
  const attacks = trophyWarsBotReplayAttacks(state({
    pieces: [
      { ...piece('bot-a'), owner_user_id: 'bot-user' },
      { ...piece('player-a'), owner_user_id: 'player-user' },
      { ...piece('player-b'), owner_user_id: 'teammate-user' },
    ],
    bot_attack_events: [
      { event_id: 'enemy-spin', kind: 'trophy_attack', attacker_id: 'bot-a', target_id: 'player-a', attacker_outcome: 'hit' },
      { event_id: 'player-spin', kind: 'trophy_attack', attacker_id: 'player-a', target_id: 'bot-a', attacker_outcome: 'hit' },
      { event_id: 'teammate-spin', kind: 'trophy_attack', attacker_id: 'player-b', target_id: 'bot-a', attacker_outcome: 'hit' },
    ],
  }));

  assert.deepEqual(
    trophyWarsPlayerSpinnerAttacks(attacks, 'player-user', false).map(({ event }) => event.event_id),
    ['player-spin', 'teammate-spin'],
  );
  assert.deepEqual(
    trophyWarsPlayerSpinnerAttacks(attacks, 'player-user', true).map(({ event }) => event.event_id),
    ['player-spin'],
  );
  assert.deepEqual(trophyWarsPlayerSpinnerAttacks(attacks, null, true), []);
});

test('only the final opponent attack that ends a match is replayed as a defeat spinner', () => {
  const attacks = trophyWarsBotReplayAttacks(state({
    pieces: [piece('bot-a'), piece('player-a')],
    bot_attack_events: [
      { event_id: 'not-final', kind: 'trophy_attack', attacker_id: 'bot-a', target_id: 'player-a', attacker_outcome: 'miss' },
      { event_id: 'final-hit', kind: 'trophy_attack', attacker_id: 'bot-a', target_id: 'player-a', attacker_outcome: 'hit', target_knocked_out: true },
    ],
  }));

  assert.deepEqual(
    trophyWarsFinalDefeatSpinnerAttack(attacks, 'north').map(({ event }) => event.event_id),
    ['final-hit'],
  );
  assert.deepEqual(trophyWarsFinalDefeatSpinnerAttack(attacks, 'south'), []);
});

test('visible attack replay includes each enemy attack against the current player and local attacks', () => {
  const attacks = trophyWarsBotReplayAttacks(state({
    pieces: [
      { ...piece('bot-a'), owner_user_id: 'enemy' },
      { ...piece('player-a'), owner_user_id: 'player' },
      { ...piece('player-b'), owner_user_id: 'teammate' },
    ],
    bot_attack_events: [
      { event_id: 'enemy-hit', kind: 'trophy_attack', attacker_id: 'bot-a', target_id: 'player-a', attacker_outcome: 'hit' },
      { event_id: 'enemy-teammate', kind: 'trophy_attack', attacker_id: 'bot-a', target_id: 'player-b', attacker_outcome: 'hit' },
      { event_id: 'local-attack', kind: 'trophy_attack', attacker_id: 'player-a', target_id: 'bot-a', attacker_outcome: 'hit' },
      { event_id: 'enemy-base-hit', kind: 'base_attack', attacker_id: 'bot-a', base_side: 'south', attacker_outcome: 'hit' },
    ],
  }));

  assert.deepEqual(
    trophyWarsVisibleSpinnerAttacks(attacks, 'player', true).map(({ event }) => event.event_id),
    ['enemy-hit', 'local-attack', 'enemy-base-hit'],
  );
  assert.deepEqual(
    trophyWarsVisibleSpinnerAttacks(attacks, null, false).map(({ event }) => event.event_id),
    ['enemy-hit', 'enemy-teammate', 'local-attack', 'enemy-base-hit'],
  );
});
