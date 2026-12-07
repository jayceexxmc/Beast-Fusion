import assert from 'node:assert/strict';
import test from 'node:test';
import { careHasMultipleReadyLevels, careLevelClaimMessage } from './care-level-utils';

test('detects multiple ready pet levels using the increasing 80-XP curve', () => {
  assert.equal(careHasMultipleReadyLevels({ level: 1, xp: 800, needed: 800, ready: true, passive_per_hour: 10 }), false);
  assert.equal(careHasMultipleReadyLevels({ level: 1, xp: 1679, needed: 800, ready: true, passive_per_hour: 10 }), false);
  assert.equal(careHasMultipleReadyLevels({ level: 1, xp: 1680, needed: 800, ready: true, passive_per_hour: 10 }), true);
});

test('formats a single level without a redundant range', () => {
  assert.equal(careLevelClaimMessage({
    kind: 'level', message: '', levels_claimed: 1, level_before: 10, level_after: 11,
  }), 'Claimed 1 pet level (11).');
});

test('keeps a range for multiple claimed levels', () => {
  assert.equal(careLevelClaimMessage({
    kind: 'level', message: '', levels_claimed: 3, level_before: 10, level_after: 13,
  }), 'Claimed 3 pet levels (11–13).');
});
