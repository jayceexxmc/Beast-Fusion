import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COIN_SHIELD_PROTECTION_PER_SHIELD,
  MAX_COIN_SHIELDS_PER_MATCH,
  coinShieldProtectionLimit,
  maximumCoinShieldsForWager,
} from './coin-shield-utils';

test('maximum Blackjack shield selection covers the wager in 1,000-coin units', () => {
  for (const [wager, expected] of [
    [1, 1], [500, 1], [1000, 1], [1001, 2], [1499, 2],
    [1500, 2], [2000, 2], [2001, 3], [5000, 5], [10000, 10],
  ]) {
    assert.equal(maximumCoinShieldsForWager(wager), expected, `wager ${wager}`);
  }
});

test('non-positive or non-finite wagers do not calculate a shield requirement', () => {
  assert.equal(maximumCoinShieldsForWager(0), 0);
  assert.equal(maximumCoinShieldsForWager(-1), 0);
  assert.equal(maximumCoinShieldsForWager(Number.NaN), 0);
});

test('each selected shield covers up to 1,000 coins, with the per-match safety cap', () => {
  assert.equal(COIN_SHIELD_PROTECTION_PER_SHIELD, 1_000);
  assert.equal(coinShieldProtectionLimit(0), 0);
  assert.equal(coinShieldProtectionLimit(2), 2_000);
  assert.equal(coinShieldProtectionLimit(2.9), 2_000);
  assert.equal(coinShieldProtectionLimit(MAX_COIN_SHIELDS_PER_MATCH + 1), 200_000);
  assert.equal(coinShieldProtectionLimit(Number.NaN), 0);
});
