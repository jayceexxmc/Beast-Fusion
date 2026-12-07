import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDoubleWeekendActive } from './double-weekend';

test('Double Weekend starts Friday at 3 PM Eastern across daylight-saving changes', () => {
  assert.equal(isDoubleWeekendActive(new Date('2026-11-06T19:59:59Z')), false);
  assert.equal(isDoubleWeekendActive(new Date('2026-11-06T20:00:00Z')), true);
  assert.equal(isDoubleWeekendActive(new Date('2026-07-10T18:59:59Z')), false);
  assert.equal(isDoubleWeekendActive(new Date('2026-07-10T19:00:00Z')), true);
  assert.equal(isDoubleWeekendActive(new Date('2026-11-07T17:00:00Z')), true);
  assert.equal(isDoubleWeekendActive(new Date('2026-11-09T17:00:00Z')), false);
});
