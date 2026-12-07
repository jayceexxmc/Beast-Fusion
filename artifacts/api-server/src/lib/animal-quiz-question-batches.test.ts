import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidAnimalQuizBatchOffset } from './animal-quiz-question-batches.js';

test('accepts legacy twenty-question boundaries and the new fifty-question boundary', () => {
  for (const count of [20, 40, 50, 60, 70, 90]) {
    assert.equal(isValidAnimalQuizBatchOffset(count), true, `${count} should be an allowed boundary`);
  }
});

test('rejects incomplete or misaligned question batches', () => {
  for (const count of [0, 19, 21, 30, 49, 51, 69, 71, 50.5]) {
    assert.equal(isValidAnimalQuizBatchOffset(count), false, `${count} should not be an allowed boundary`);
  }
});
