import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calculateSparBonusTaps,
  getSparWaveTargetCount,
  MAX_SIMULTANEOUS_TARGETS,
  MAX_TARGET_GOAL,
  MIN_SIMULTANEOUS_TARGETS,
  MIN_TARGET_GOAL,
} from './care-playpen-spar-rules';

test('Spar drill raises the target quota and missed targets reduce only the earned bonus', () => {
  assert.equal(MIN_TARGET_GOAL, 12);
  assert.equal(MAX_TARGET_GOAL, 20);
  assert.equal(calculateSparBonusTaps(11, 12, 0), 0);
  assert.equal(calculateSparBonusTaps(14, 12, 0), 2);
  assert.equal(calculateSparBonusTaps(14, 12, 1), 1);
  assert.equal(calculateSparBonusTaps(13, 12, 4), 0);
});

test('Spar target waves vary from two through five targets', () => {
  assert.equal(MIN_SIMULTANEOUS_TARGETS, 2);
  assert.equal(MAX_SIMULTANEOUS_TARGETS, 5);
  assert.deepEqual([0, 0.25, 0.5, 0.75, 0.999].map(getSparWaveTargetCount), [2, 3, 4, 5, 5]);
  assert.equal(getSparWaveTargetCount(-1), 2);
  assert.equal(getSparWaveTargetCount(1), 5);
});
