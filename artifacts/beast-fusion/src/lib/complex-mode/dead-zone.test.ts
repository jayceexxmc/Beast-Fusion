import assert from 'node:assert/strict';
import test from 'node:test';
import { createComplexState, projectComplexState, resolveComplexTurn, type ComplexCardInput } from '@workspace/game-engines';
import { COMPLEX_LANE_FACTORS } from './rules';

function deck(prefix: string): ComplexCardInput[] {
  const rarities = [
    'common', 'common', 'common', 'common',
    'uncommon', 'uncommon', 'uncommon',
    'rare', 'rare', 'rare',
    'epic', 'epic', 'epic',
    'legendary', 'legendary', 'legendary',
  ] as const;
  return Array.from({ length: 16 }, (_, index) => ({
    cardId: `${prefix}-${index}`,
    name: `${prefix} card ${index + 1}`,
    rarity: rarities[index],
    elements: ['Air'],
    abilityId: 'herd',
    category: 'Animal',
  }));
}

function play(state: ReturnType<typeof createComplexState>, userId: string) {
  return {
    instance_id: state.players.find((player) => player.userId === userId)!.hand[0],
    lane: 'left' as const,
    slot: 0,
  };
}

test('Dead Zone destroys each player’s first card there, then allows later plays', () => {
  let state = createComplexState('player', 'opponent', deck('player'), deck('opponent'), 8361);
  state.lanes[0].factor = 'dead_zone';
  const firstCards = [play(state, 'player'), play(state, 'opponent')];

  state = resolveComplexTurn(state, {
    player: [firstCards[0]],
    opponent: [firstCards[1]],
  });

  for (const firstCard of firstCards) {
    assert.ok(state.destroyed.some((card) => card.instanceId === firstCard.instance_id));
  }
  assert.deepEqual(new Set(state.lanes[0].deadZonePlayers), new Set(['player', 'opponent']));
  assert.equal(state.events.filter((event) => event.startsWith('Dead Zone destroyed')).length, 2);
  const destructionEffects = projectComplexState(state, 'player').resolution_steps
    ?.flatMap((step) => step.destroyed_cards ?? []) ?? [];
  assert.equal(destructionEffects.length, 2);
  assert.ok(destructionEffects.every((effect) =>
    effect.lane === 'left' && effect.slot === 0 && !effect.animate,
  ));
  assert.deepEqual(new Set(destructionEffects.map((effect) => effect.side)), new Set(['mine', 'opponent']));

  const laterCards = [play(state, 'player'), play(state, 'opponent')];
  state = resolveComplexTurn(state, {
    player: [laterCards[0]],
    opponent: [laterCards[1]],
  });

  for (const laterCard of laterCards) {
    assert.ok(state.board.some((card) => card.instanceId === laterCard.instance_id && !card.destroyed && card.abilityTriggered));
    assert.ok(!state.destroyed.some((card) => card.instanceId === laterCard.instance_id));
  }
});

test('Dead Zone destroys a Brooder before revealing it or triggering its ability', () => {
  let state = createComplexState('player', 'opponent', deck('player'), deck('opponent'), 8427);
  state.lanes[0].factor = 'dead_zone';
  const brooder = state.players[0].deck[0];
  brooder.abilityId = 'brooder';
  state.players[0].hand = [brooder.instanceId];
  state.players[0].drawPile = state.players[0].drawPile.filter((id) => id !== brooder.instanceId);
  state.players[1].hand = [];

  state = resolveComplexTurn(state, {
    player: [{ instance_id: brooder.instanceId, lane: 'left', slot: 0 }],
    opponent: [],
  });

  const destroyedBrooder = state.destroyed.find((card) => card.instanceId === brooder.instanceId);
  assert.ok(destroyedBrooder);
  assert.equal(destroyedBrooder.revealed, false);
  assert.equal(destroyedBrooder.abilityTriggered, true);
  assert.equal(state.board.some((card) => card.cardId === 'egg'), false);
  assert.equal(state.lastPlayedAbilityByPlayer?.player, undefined);
});

test('Dead Zone description explains its first-card destruction rule', () => {
  assert.equal(
    COMPLEX_LANE_FACTORS.find((factor) => factor.id === 'dead_zone')?.description,
    'The first card played here is destroyed by each player.',
  );
});
