import assert from 'node:assert/strict';
import test from 'node:test';
import { highestPowerInHand } from './arena-scoring';

test('highest Power is null for an empty hand', () => {
  assert.equal(highestPowerInHand([]), null);
});

test('highest Power includes tied cards', () => {
  const hand = [{ id: 'lower', power: 4 }, { id: 'top-a', power: 10 }, { id: 'top-b', power: 10 }];
  const highest = highestPowerInHand(hand);
  assert.equal(highest, 10);
  assert.deepEqual(hand.filter((card) => card.power === highest).map((card) => card.id), ['top-a', 'top-b']);
});

test('a newly drawn card can become the highest Power card', () => {
  const hand = [{ power: 4 }, { power: 7 }];
  assert.equal(highestPowerInHand(hand), 7);
  hand.push({ power: 9 });
  assert.equal(highestPowerInHand(hand), 9);
});

test('highest Power recalculates when card Power changes', () => {
  const hand = [{ power: 7 }, { power: 9 }];
  assert.equal(highestPowerInHand(hand), 9);
  hand[0].power = 11;
  assert.equal(highestPowerInHand(hand), 11);
});
