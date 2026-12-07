import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountLevelForXp,
  accountLevelProgress,
  accountLevelRequiredXp,
  accountXpBeforeLevel,
  accountXpToNext,
} from './account-level';
import {
  accountLevelCoinReward,
  accountLevelCoinTotal,
  accountLevelCoinsGained,
} from './account-level-coins';

test('account level-up coins rise by 100 per level and cap each level at 1,000', () => {
  for (const [level, reward, total] of [
    [1, 0, 0],
    [2, 100, 100],
    [3, 200, 300],
    [10, 900, 4_500],
    [11, 1_000, 5_500],
    [12, 1_000, 6_500],
    [7_000, 1_000, 6_994_500],
  ]) {
    assert.equal(accountLevelCoinReward(level), reward, `reward at level ${level}`);
    assert.equal(accountLevelCoinTotal(level), total, `cumulative coins at level ${level}`);
  }
  assert.equal(accountLevelCoinsGained(1, 4), 600);
  assert.equal(accountLevelCoinsGained(10, 12), 2_000);
  assert.equal(accountLevelCoinsGained(12, 10), 0);
});

test('account XP costs rise by 50 and stop at 5,000 without capping levels', () => {
  assert.equal(accountLevelRequiredXp(1), 100);
  assert.equal(accountLevelRequiredXp(2), 150);
  assert.equal(accountLevelRequiredXp(98), 4_950);
  assert.equal(accountLevelRequiredXp(99), 5_000);
  assert.equal(accountLevelRequiredXp(100), 5_000);
  assert.equal(accountLevelRequiredXp(10_000), 5_000);
  assert.equal(accountXpBeforeLevel(99), 247_450);
  assert.equal(accountXpBeforeLevel(100), 252_450);
  assert.equal(accountXpBeforeLevel(101), 257_450);
  assert.equal(accountXpBeforeLevel(250), 1_002_450);
});

test('account levels and progress respect exact XP boundaries', () => {
  assert.equal(accountLevelForXp(0), 1);
  assert.equal(accountLevelForXp(99), 1);
  assert.equal(accountLevelForXp(100), 2);
  assert.equal(accountLevelForXp(249), 2);
  assert.equal(accountLevelForXp(250), 3);
  assert.equal(accountLevelForXp(252_449), 99);
  assert.equal(accountLevelForXp(252_450), 100);
  assert.equal(accountLevelForXp(257_449), 100);
  assert.equal(accountLevelForXp(257_450), 101);
  assert.equal(accountLevelForXp(1_002_450), 250);
  assert.equal(accountXpToNext(252_450), 5_000);
  assert.equal(accountXpToNext(257_449), 1);
  assert.equal(accountLevelProgress(252_450), 0);
  assert.equal(accountLevelProgress(257_449), 99.98);
  assert.equal(accountLevelProgress(257_450), 0);
});

test('invalid and negative XP safely resolve to the starting level', () => {
  assert.equal(accountLevelForXp(-1), 1);
  assert.equal(accountLevelForXp(Number.NaN), 1);
  assert.equal(accountLevelForXp(Number.POSITIVE_INFINITY), 1);
  assert.equal(accountXpToNext(-50), 100);
  assert.equal(accountLevelProgress(Number.NaN), 0);
});
