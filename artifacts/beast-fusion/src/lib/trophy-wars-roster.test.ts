import test from 'node:test';
import assert from 'node:assert/strict';
import type { TrophyWarsBoardState } from './trophy-wars-engine';
import { rosterFromMatch } from './trophy-wars-roster';

function makeState(coOpStatus: TrophyWarsBoardState['co_op_status'], owners: string[]) {
  return {
    co_op_status: coOpStatus,
    pieces: owners.map((owner, index) => ({
      id: `piece-${index}`,
      side: index < owners.length - 1 ? 'south' : 'north',
      owner_user_id: owner,
      trophy_id: `trophy-${index}`,
      trophy_name: `Trophy ${index}`,
      image_url: '',
      form: 'standard',
      class: index === 0 ? 'defender' : 'all_rounder',
      node_id: null,
      hp: 1,
      max_hp: 1,
      damage_bonus: 0,
      movement_bonus: 0,
      hit_bonus: 0,
      counter_bonus: 0,
      knockouts: 0,
    })),
  } as TrophyWarsBoardState;
}

test('completed solo matches restore all six south-side pieces for a rematch', () => {
  const state = makeState('solo', ['player', 'player', 'player', 'player', 'player', 'player', 'opponent']);
  const restored = rosterFromMatch(state, 'solo', 'player');
  assert.equal(restored.mode, 'solo');
  assert.equal(restored.roster.length, 6);
  assert.deepEqual(restored.roster.map((item) => item.trophy_id), [
    'trophy-0', 'trophy-1', 'trophy-2', 'trophy-3', 'trophy-4', 'trophy-5',
  ]);
});

test('completed friend co-op matches restore only the current player’s three pieces', () => {
  const state = makeState('playing', ['player', 'player', 'player', 'partner', 'partner', 'partner', 'opponent']);
  const restored = rosterFromMatch(state, 'playing', 'player');
  assert.equal(restored.mode, 'friend');
  assert.equal(restored.roster.length, 3);
  assert.ok(restored.roster.every((item) => ['trophy-0', 'trophy-1', 'trophy-2'].includes(item.trophy_id)));
});

test('completed bot co-op matches restore the player’s three pieces', () => {
  const state = makeState('bot', ['player', 'player', 'player', 'trophy-bot', 'trophy-bot', 'trophy-bot', 'opponent']);
  const restored = rosterFromMatch(state, 'bot', 'player');
  assert.equal(restored.mode, 'bot');
  assert.equal(restored.roster.length, 3);
  assert.ok(restored.roster.every((item) => ['trophy-0', 'trophy-1', 'trophy-2'].includes(item.trophy_id)));
});
