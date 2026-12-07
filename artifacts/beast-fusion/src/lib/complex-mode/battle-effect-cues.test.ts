import assert from 'node:assert/strict';
import test from 'node:test';
import { COMPLEX_ABILITIES } from './rules';
import { complexBattleEffectCues } from './battle-effect-cues';

const card = (instanceId: string, abilityId = 'healer', extra = {}) => ({
  instanceId, abilityId, revealed: true, lane: 'left', slot: 0, abilityActive: true, ...extra,
});
const step = (board: ReturnType<typeof card>[], extra = {}) => ({
  kind: 'play' as const, board, lanes: [{ id: 'left', factor: 'water_plus_two' }], power_changes: [], ...extra,
});

test('every registered ability receives field-entry feedback at its actual reveal step', () => {
  for (const ability of COMPLEX_ABILITIES) {
    const current = card('source', ability.id);
    assert.deepEqual(complexBattleEffectCues([card('source', 'hidden', { revealed: false })], step([current])).map(c => c.abilityId), [ability.id]);
  }
});
test('staging, hidden and disabled cards never reveal an ability effect', () => {
  assert.deepEqual(complexBattleEffectCues([], step([card('a')], { kind: 'stage' })), []);
  assert.deepEqual(complexBattleEffectCues([], step([card('a', 'healer', { revealed: false })])), []);
  assert.deepEqual(complexBattleEffectCues([], step([card('a', 'hidden')])), []);
  assert.deepEqual(complexBattleEffectCues([], step([card('a', 'healer', { abilityActive: false })])), []);
  assert.deepEqual(complexBattleEffectCues([], step([card('a')], { lanes: [{ id: 'left', factor: 'no_abilities' }] })), []);
});
test('Dead Zone still allows abilities on cards that survive its first-card rule', () => {
  assert.deepEqual(
    complexBattleEffectCues([], step([card('a')], { lanes: [{ id: 'left', factor: 'dead_zone' }] })).map(c => c.abilityId),
    ['healer'],
  );
});
test('unchanged polling and lock-in do not replay field entry', () => {
  const board = [card('a')];
  assert.deepEqual(complexBattleEffectCues(board, step(board)), []);
});
test('recurring resolved abilities animate visible source and recipient', () => {
  const board = [card('source', 'leech'), card('target', 'immune', { slot: 1 })];
  const cues = complexBattleEffectCues(board, step(board, {
    kind: 'turn_end', power_changes: [{ instanceId: 'target', sources: [{ sourceId: 'leech', amount: -2 }] }],
  }));
  assert.deepEqual(cues.map(c => [c.instanceId, c.abilityId]).sort(), [['source', 'leech'], ['target', 'leech']]);
});
test('masked or absent hidden sources cannot disclose an ability via impacts', () => {
  const board = [card('hidden', 'hidden', { revealed: false }), card('target')];
  for (const sourceId of ['hidden_effect', 'leech']) {
    assert.deepEqual(complexBattleEffectCues(board, step(board, {
      power_changes: [{ instanceId: 'target', sources: [{ sourceId, amount: -2 }] }],
    })), []);
  }
});
test('a lane modifier is not falsely presented as an ability, and entry wins over incidental impacts', () => {
  const source = card('source', 'leech');
  const target = card('target', 'healer', { slot: 1 });
  assert.deepEqual(complexBattleEffectCues([source], step([source, target], {
    power_changes: [{ instanceId: 'target', sources: [{ sourceId: 'water_plus_two', amount: 2 }, { sourceId: 'leech', amount: -2 }] }],
  })).find(c => c.instanceId === 'target')?.abilityId, 'healer');
});
test('self-moving cards animate without numeric deltas and destroyed cards do not linger', () => {
  const before = card('a', 'traveler');
  const after = card('a', 'traveler', { lane: 'right' });
  assert.equal(complexBattleEffectCues([before], step([after], { kind: 'turn_end' }))[0]?.abilityId, 'traveler');
  assert.deepEqual(complexBattleEffectCues([], step([card('a', 'healer', { destroyed: true })])), []);
});
