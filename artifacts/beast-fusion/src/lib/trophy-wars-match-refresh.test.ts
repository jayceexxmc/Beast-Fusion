import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldApplyTrophyWarsMatchRefresh } from './trophy-wars-match-refresh';

test('discards a co-op refresh that started before a newer action', () => {
  assert.equal(shouldApplyTrophyWarsMatchRefresh(4, 5, false), false);
});

test('does not apply a refresh while a match action is running', () => {
  assert.equal(shouldApplyTrophyWarsMatchRefresh(5, 5, true), false);
});

test('applies a current refresh when no action is running', () => {
  assert.equal(shouldApplyTrophyWarsMatchRefresh(5, 5, false), true);
});
