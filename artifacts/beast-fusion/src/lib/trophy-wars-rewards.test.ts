import assert from 'node:assert/strict';
import test from 'node:test';
import { trophyWarsRewardBreakdown } from './trophy-wars-rewards';
import type { TrophyWarsPayout } from './trophy-wars-db';

function payout(overrides: Partial<TrophyWarsPayout> = {}): TrophyWarsPayout {
  return {
    winner: 'south',
    coins: 0,
    xp: 0,
    gems: 0,
    knockouts: 0,
    base_hits: 0,
    forfeited: false,
    ...overrides,
  };
}

test('breaks down win coins and account XP into base, knockout, and base-hit rewards', () => {
  const breakdown = trophyWarsRewardBreakdown(payout({
    coins: 350,
    xp: 250,
    knockouts: 2,
    base_hits: 1,
  }));

  assert.equal(breakdown.won, true);
  assert.deepEqual(breakdown.coins, { base: 250, knockouts: 50, baseHits: 50 });
  assert.deepEqual(breakdown.accountXp, { base: 150, knockouts: 50, baseHits: 50 });
});

test('shows no rewards when the player forfeits after qualifying effort', () => {
  const breakdown = trophyWarsRewardBreakdown(payout({
    winner: 'north',
    coins: 125,
    xp: 100,
    knockouts: 2,
    forfeited: true,
  }));

  assert.equal(breakdown.won, false);
  assert.equal(breakdown.noRewardForfeit, true);
  assert.deepEqual(breakdown.coins, { base: 0, knockouts: 0, baseHits: 0 });
  assert.deepEqual(breakdown.accountXp, { base: 0, knockouts: 0, baseHits: 0 });
});

test('explains a forfeit without showing match rewards', () => {
  const breakdown = trophyWarsRewardBreakdown(payout({
    winner: 'north',
    knockouts: 1,
    forfeited: true,
  }));

  assert.equal(breakdown.noRewardForfeit, true);
  assert.deepEqual(breakdown.coins, { base: 0, knockouts: 0, baseHits: 0 });
  assert.deepEqual(breakdown.accountXp, { base: 0, knockouts: 0, baseHits: 0 });
});
