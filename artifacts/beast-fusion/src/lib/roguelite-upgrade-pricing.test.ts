import test from 'node:test';
import assert from 'node:assert/strict';
import { rogueliteUpgradeCost } from './roguelite-upgrade-pricing';

test('Power upgrades rise by 10 RP on each purchase in the run', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((count) => rogueliteUpgradeCost('power', count)),
    [10, 20, 30, 40, 50, 60],
  );
});

test('Add Element costs twice the previous 35 RP price', () => {
  assert.equal(rogueliteUpgradeCost('element'), 70);
});

test('other upgrade prices stay unchanged', () => {
  assert.equal(rogueliteUpgradeCost('ability'), 10);
  assert.equal(rogueliteUpgradeCost('rarity'), 50);
});

test('invalid Power purchase counts do not create negative or non-finite prices', () => {
  assert.equal(rogueliteUpgradeCost('power', -3), 10);
  assert.equal(rogueliteUpgradeCost('power', Number.NaN), 10);
  assert.equal(rogueliteUpgradeCost('power', Number.POSITIVE_INFINITY), 10);
});
