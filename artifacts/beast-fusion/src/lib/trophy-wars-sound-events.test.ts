import assert from 'node:assert/strict';
import test from 'node:test';
import type { TrophyWarsBoardState, TrophyWarsPiece } from './trophy-wars-engine';
import { trophyWarsSoundEvents } from './game-sound-events';

type SoundState = TrophyWarsBoardState & {
  last_event?: { kind: string; [key: string]: unknown } | null;
};

function boardState(overrides: Partial<SoundState> = {}): SoundState {
  return {
    nodes: [],
    edges: [],
    pieces: [],
    powerups: [],
    base_hp: { north: 3, south: 3 },
    active_side: 'south',
    turn_number: 1,
    moves_used: 0,
    attack_used: false,
    turn_expires_at: null,
    winner: null,
    forest_bear_events: [],
    ...overrides,
  };
}

function piece(node_id: string | null): TrophyWarsPiece {
  return {
    id: 'piece-1',
    side: 'south',
    trophy_id: 'trophy-1',
    trophy_name: 'Test Trophy',
    image_url: '',
    form: 'standard',
    class: 'defender',
    node_id,
    hp: 2,
    max_hp: 2,
    damage_bonus: 0,
    movement_bonus: 0,
    hit_bonus: 0,
    counter_bonus: 0,
    knockouts: 0,
  };
}

test('Trophy Wars movement sound plays only after a piece position changes', () => {
  const before = boardState({ pieces: [piece(null)] });
  const unchanged = boardState({ pieces: [piece(null)] });
  const moved = boardState({ pieces: [piece('n1')], moves_used: 1 });

  assert.deepEqual(trophyWarsSoundEvents(before, unchanged), []);
  assert.equal(trophyWarsSoundEvents(before, moved)[0]?.sound, 'trophy-move');
});

test('Trophy Wars attack and defense outcomes receive distinct sounds', () => {
  const before = boardState();
  const expected = new Map([
    ['hit', 'trophy-hit'],
    ['miss', 'trophy-miss'],
    ['protect', 'trophy-protect'],
    ['counter', 'trophy-counter'],
  ]);

  for (const [outcome, sound] of expected) {
    const after = boardState({
      attack_used: true,
      last_event: { kind: 'base_attack', attacker_outcome: outcome },
    });
    assert.equal(trophyWarsSoundEvents(before, after)[0]?.sound, sound);
  }

  const doubleOutcome = boardState({
    attack_used: true,
    last_event: { kind: 'trophy_attack', attacker_outcome: 'hit', target_outcome: 'protect' },
  });
  assert.deepEqual(trophyWarsSoundEvents(before, doubleOutcome).map((event) => event.sound), ['trophy-hit', 'trophy-protect']);
});

test('Exploder knockouts play one soft explosion sound, including repeated attacks', () => {
  const before = boardState();
  const explosion = boardState({
    attack_used: true,
    attacks_used: 1,
    last_event: {
      kind: 'trophy_attack',
      attacker_id: 'exploder-piece',
      target_id: 'target-piece',
      attacker_outcome: 'explosion',
      target_outcome: 'explosion',
      attacker_knocked_out: true,
      target_knocked_out: true,
    },
  });
  assert.deepEqual(trophyWarsSoundEvents(before, explosion).map((event) => event.sound), ['trophy-explosion']);

  const sameOutcomeAgain = { ...explosion, attacks_used: 2 };
  assert.deepEqual(trophyWarsSoundEvents(explosion, sameOutcomeAgain).map((event) => event.sound), ['trophy-explosion']);
});

test('Trophy Wars power-ups and Grizzly Bear events have confirmed feedback', () => {
  const before = boardState();
  const powerUp = boardState({
    last_event: { kind: 'powerup', piece_id: 'piece-1', powerup_type: 'hit_chance' },
  });
  assert.equal(trophyWarsSoundEvents(before, powerUp)[0]?.sound, 'trophy-powerup');

  const bearEvents = boardState({
    forest_bear_events: [
      { id: 'spawn-1', kind: 'forest_bear_spawn' },
      { id: 'move-1', kind: 'forest_bear_move' },
      { id: 'attack-1', kind: 'forest_bear_attack', outcome: 'miss' },
    ],
  });
  assert.deepEqual(trophyWarsSoundEvents(before, bearEvents).map((event) => event.sound), ['place', 'trophy-move', 'trophy-miss']);
});
