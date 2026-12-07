import assert from 'node:assert/strict';
import test from 'node:test';
import { careFeedPreview, careFeedXp, careFoodToFull } from './care-feed-xp';

test('treat bundles award one-fifth of the former Pet XP rate', () => {
  for (const [quantity, expected] of [[1, 4], [5, 22], [10, 48], [20, 104], [7, 30]] as const) {
    assert.equal(careFeedXp(quantity), expected, `${quantity} treats`);
  }
});

test('feed previews use the reduced base and bonus XP for fixed and Max amounts', () => {
  assert.deepEqual(careFeedPreview(20, 20), {
    quantity: 20, xp: 104, potentialXp: 104, bonusXp: 24, potentialBonusXp: 24, capped: false,
  });
  assert.deepEqual(careFeedPreview('max', 7), {
    quantity: 7, xp: 30, potentialXp: 30, bonusXp: 2, potentialBonusXp: 2, capped: false,
  });
});

test('quick feed uses only enough available food to restore hunger to full', () => {
  assert.equal(careFoodToFull(75, 10), 3);
  assert.equal(careFoodToFull(71, 10), 3);
  assert.equal(careFoodToFull(20, 4), 4);
  assert.equal(careFoodToFull(20, 0), 0);
  assert.equal(careFoodToFull(100, 10), 0);
  assert.equal(careFoodToFull(-20, 2), 2);
  assert.equal(careFoodToFull(140, 4), 0);
});
