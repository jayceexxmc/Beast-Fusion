import assert from 'node:assert/strict';
import test from 'node:test';
import type { TrophyWarsBoardState, TrophyWarsPiece } from './trophy-wars-engine';
import { trophyWarsKnockoutRevealActors } from './trophy-wars-knockout-reveal';

const piece = (overrides: Partial<TrophyWarsPiece> = {}): TrophyWarsPiece => ({
  id: 'target-1',
  side: 'north',
  trophy_id: 'trophy-1',
  trophy_name: 'Hill Partridge',
  image_url: '/partridge.webp',
  form: 'normal',
  class: 'defender',
  node_id: 'node-4',
  hp: 2,
  max_hp: 2,
  damage_bonus: 0,
  movement_bonus: 0,
  hit_bonus: 0,
  counter_bonus: 0,
  knockouts: 0,
  ...overrides,
});

const state = (overrides: Partial<TrophyWarsBoardState> = {}): TrophyWarsBoardState => ({
  nodes: [],
  edges: [],
  pieces: [],
  powerups: [],
  base_hp: { north: 3, south: 3 },
  active_side: 'south',
  turn_number: 2,
  moves_used: 0,
  attack_used: false,
  turn_expires_at: null,
  winner: null,
  ...overrides,
});

test('keeps a knocked-out trophy at its previous landing spot for the attack reveal', () => {
  const previous = state({ pieces: [piece()] });
  const current = state({
    pieces: [piece({ node_id: null, hp: 0 })],
    last_event: {
      kind: 'trophy_attack',
      attacker_id: 'attacker-1',
      target_id: 'target-1',
      target_knocked_out: true,
    },
  });

  assert.deepEqual(trophyWarsKnockoutRevealActors(previous, current), [{
    id: 'target-1',
    nodeId: 'node-4',
    name: 'Hill Partridge',
    imageUrl: '/partridge.webp',
    side: 'north',
  }]);
});

test('does not show a knockout reveal for non-lethal attacks', () => {
  const previous = state({ pieces: [piece()] });
  const current = state({
    pieces: [piece({ hp: 1 })],
    last_event: {
      kind: 'trophy_attack',
      attacker_id: 'attacker-1',
      target_id: 'target-1',
      target_knocked_out: false,
    },
  });

  assert.deepEqual(trophyWarsKnockoutRevealActors(previous, current), []);
});

test('includes knockouts from newly recorded bot attacks and the forest bear', () => {
  const previous = state({
    pieces: [piece()],
    forest_bear: {
      id: 'forest_bear',
      trophy_id: null,
      trophy_name: 'Grizzly Bear',
      image_url: '/bear.webp',
      node_id: 'node-8',
      hp: 1,
      max_hp: 1,
      active: true,
    },
  });
  const current = state({
    pieces: [piece({ node_id: null, hp: 0 })],
    forest_bear: { ...previous.forest_bear!, node_id: null, hp: 0, active: false },
    bot_attack_events: [{
      event_id: 'attack-1',
      kind: 'trophy_attack',
      attacker_id: 'attacker-1',
      target_id: 'target-1',
      attacker_outcome: 'hit',
      target_knocked_out: true,
    }, {
      event_id: 'attack-2',
      kind: 'trophy_attacks_forest_bear',
      attacker_id: 'attacker-2',
      target_id: 'forest_bear',
      attacker_outcome: 'hit',
      target_knocked_out: true,
    }],
  });

  assert.deepEqual(
    trophyWarsKnockoutRevealActors(previous, current).map(({ id, nodeId }) => ({ id, nodeId })),
    [{ id: 'target-1', nodeId: 'node-4' }, { id: 'forest_bear', nodeId: 'node-8' }],
  );
});
