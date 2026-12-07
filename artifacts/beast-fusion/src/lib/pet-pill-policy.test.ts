import test from 'node:test';
import assert from 'node:assert/strict';
import { petPillCostForLevels, petPillMaxLevelsAffordable } from './pet-pill-policy';

test('the next level costs one more pill at each 100-level boundary', () => {
  assert.deepEqual(
    [0, 99, 100, 199, 200, 299, 300].map((level) => petPillCostForLevels(level, 1)),
    [1, 1, 2, 2, 3, 3, 4],
  );
});

test('multi-level requests sum the costs across level boundaries', () => {
  assert.equal(petPillCostForLevels(99, 2), 3);
  assert.equal(petPillCostForLevels(199, 2), 5);
  assert.equal(petPillCostForLevels(99, 101), 201);
  assert.equal(petPillCostForLevels(1_000_000_000, 1), 10_000_001);
});

test('Max selects the largest affordable number of levels', () => {
  assert.equal(petPillMaxLevelsAffordable(99, 3), 2);
  assert.equal(petPillMaxLevelsAffordable(100, 1), 0);
  assert.equal(petPillMaxLevelsAffordable(100, 2), 1);
  assert.equal(petPillMaxLevelsAffordable(199, 5), 2);
  assert.equal(petPillMaxLevelsAffordable(200, 5), 1);
  assert.equal(petPillMaxLevelsAffordable(200, 0), 0);
});
