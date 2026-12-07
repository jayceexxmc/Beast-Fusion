import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldShowMissEffect, trophyFightHealthSlots } from './trophy-wars-fight-presentation';

test('a miss visual is suppressed when the same trophy also takes damage', () => {
  assert.equal(shouldShowMissEffect('miss', 1), false);
  assert.equal(shouldShowMissEffect('miss', 3), false);
});

test('a miss visual remains when that trophy takes no damage', () => {
  assert.equal(shouldShowMissEffect('miss', 0), true);
  assert.equal(shouldShowMissEffect('miss', undefined), true);
});

test('other outcome visuals remain available when damage is dealt', () => {
  assert.equal(shouldShowMissEffect('hit', 1), true);
  assert.equal(shouldShowMissEffect('protect', 1), true);
  assert.equal(shouldShowMissEffect('counter', 1), true);
});

test('fight heart slots gray out only the HP lost to this attack', () => {
  assert.deepEqual(trophyFightHealthSlots(1, 3, 2), [
    { isFull: true, wasLostThisFight: false },
    { isFull: false, wasLostThisFight: true },
    { isFull: false, wasLostThisFight: true },
  ]);
  assert.deepEqual(trophyFightHealthSlots(2, 3, 0), [
    { isFull: true, wasLostThisFight: false },
    { isFull: true, wasLostThisFight: false },
    { isFull: false, wasLostThisFight: false },
  ]);
});
