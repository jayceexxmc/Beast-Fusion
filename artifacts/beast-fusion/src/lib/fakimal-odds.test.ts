import test from 'node:test';
import assert from 'node:assert/strict';
import { fakimalOddsLabel } from './fakimal-odds';

test('new odds show seven chances, including the guaranteed endpoint', () => {
  assert.equal(fakimalOddsLabel(7777), '7/7,777');
  assert.equal(fakimalOddsLabel(7727), '7/7,727');
  assert.equal(fakimalOddsLabel(7), '7/7');
});

test('old receipts retain their actual one-chance odds', () => {
  assert.equal(fakimalOddsLabel(7777, 1), '1/7,777');
  assert.equal(fakimalOddsLabel(1, 1), '1/1');
});
