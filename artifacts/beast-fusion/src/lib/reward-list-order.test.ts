import assert from 'node:assert/strict';
import test from 'node:test';
import { orderMilestonesForClaim, orderQuestsForClaim } from './reward-list-order';

test('claimable quests appear first while preserving order within each state', () => {
  const quests = [
    { id: 'active', completed: false, claimed: false },
    { id: 'claimed', completed: true, claimed: true },
    { id: 'ready-1', completed: true, claimed: false },
    { id: 'ready-2', completed: true, claimed: false },
  ];

  assert.deepEqual(orderQuestsForClaim(quests).map((quest) => quest.id), [
    'ready-1', 'ready-2', 'active', 'claimed',
  ]);
});

test('pending milestones appear first, then locked progress, then awarded milestones', () => {
  const milestones = [
    { level: 10, status: 'locked' as const },
    { level: 5, status: 'awarded' as const },
    { level: 15, status: 'pending' as const },
    { level: 20, status: 'pending' as const },
  ];

  assert.deepEqual(orderMilestonesForClaim(milestones).map((milestone) => milestone.level), [
    15, 20, 10, 5,
  ]);
});
