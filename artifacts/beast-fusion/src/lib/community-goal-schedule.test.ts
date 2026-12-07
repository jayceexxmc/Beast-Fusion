import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { communityGoalStartDateIsMonday, easternMondayStart } from './community-goal-schedule';

describe('weekly community goal scheduling', () => {
  it('uses the Eastern date when determining the Monday at midnight boundaries', () => {
    assert.equal(easternMondayStart(new Date('2026-11-02T04:59:59.999Z')), '2026-10-26');
    assert.equal(easternMondayStart(new Date('2026-11-02T05:00:00.000Z')), '2026-11-02');
    assert.equal(easternMondayStart(new Date('2026-03-09T03:59:59.999Z')), '2026-03-02');
    assert.equal(easternMondayStart(new Date('2026-03-09T04:00:00.000Z')), '2026-03-09');
  });

  it('accepts only real Monday calendar dates for the admin schedule field', () => {
    assert.equal(communityGoalStartDateIsMonday('2026-11-02'), true);
    assert.equal(communityGoalStartDateIsMonday('2026-11-03'), false);
    assert.equal(communityGoalStartDateIsMonday('2026-02-31'), false);
    assert.equal(communityGoalStartDateIsMonday(''), false);
    assert.equal(communityGoalStartDateIsMonday('2026/11/02'), false);
  });
});
