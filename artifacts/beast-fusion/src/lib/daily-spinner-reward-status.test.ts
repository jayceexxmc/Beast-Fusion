import assert from 'node:assert/strict';
import test from 'node:test';
import { dailySpinnerCardOwnershipMessage } from './daily-spinner-reward-status';

test('Daily Spinner states when a card is new or a duplicate', () => {
  assert.equal(dailySpinnerCardOwnershipMessage(true), 'New card — added as your first copy.');
  assert.equal(dailySpinnerCardOwnershipMessage(false), 'Duplicate — you already owned this card.');
});

test('older spinner receipts explain when ownership status was not saved', () => {
  assert.match(dailySpinnerCardOwnershipMessage(undefined), /did not record/);
});
