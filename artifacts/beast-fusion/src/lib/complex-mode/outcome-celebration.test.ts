import assert from 'node:assert/strict';
import test from 'node:test';
import { complexOutcomeCelebrationDurationMs } from './outcome-celebration';

test('victory and defeat celebrations remain visible for their full result duration', () => {
  assert.equal(complexOutcomeCelebrationDurationMs('victory'), 6000);
  assert.equal(complexOutcomeCelebrationDurationMs('defeat'), 2000);
});
