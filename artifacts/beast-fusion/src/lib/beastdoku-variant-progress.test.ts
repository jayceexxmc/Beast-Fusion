import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beastdokuVariantProgress } from './beastdoku-variant-progress';

test('variant progress uses the requested milestones for all three difficulties', () => {
  const [easiest, normal, hard] = beastdokuVariantProgress({
    easiest_completed: 19, easy_completed: 5, normal_completed: 2,
  });
  assert.deepEqual(
    [easiest.winsNeeded, normal.winsNeeded, hard.winsNeeded],
    [20, 10, 3],
  );
  assert.deepEqual(
    [easiest.progress, normal.progress, hard.progress],
    [19, 5, 2],
  );
});

test('the bar reaches full at a reward milestone, then counts wins toward the next one', () => {
  const [easiestAtMilestone, , hardAfterMilestone] = beastdokuVariantProgress({
    easiest_completed: 40, easy_completed: 10, normal_completed: 4,
  });
  assert.equal(easiestAtMilestone.percent, 100);
  assert.equal(easiestAtMilestone.milestoneJustReached, true);
  assert.equal(hardAfterMilestone.progress, 1);
  assert.equal(hardAfterMilestone.milestoneJustReached, false);
});

test('a legacy missing Easiest count starts at zero without changing the other totals', () => {
  const [easiest, normal, hard] = beastdokuVariantProgress({
    easy_completed: 11, normal_completed: 6,
  });
  assert.deepEqual(
    [easiest.progress, normal.progress, hard.progress],
    [0, 1, 3],
  );
});
