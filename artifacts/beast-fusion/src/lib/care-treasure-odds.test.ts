import assert from 'node:assert/strict';
import test from 'node:test';
import { careTreasureChance, CARE_ONE_OF_ONE_CHANCE, CARE_TREASURE_CHANCE_BY_TIER } from './care-treasure-odds';

test('each longer Care Den exploration tier adds five percentage points', () => {
  assert.deepEqual(Object.values(CARE_TREASURE_CHANCE_BY_TIER), [5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);
});

test('legacy explorations without a tier use the matching duration band', () => {
  assert.deepEqual([5, 10, 30, 60, 120, 180, 240, 300, 360, 420, 480].map(minutes => careTreasureChance(null, minutes)),
    [5, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);
});

test('the globally unique 1/1 chance is independent and equals one in one thousand', () => {
  assert.equal(CARE_ONE_OF_ONE_CHANCE, 0.1);
});
