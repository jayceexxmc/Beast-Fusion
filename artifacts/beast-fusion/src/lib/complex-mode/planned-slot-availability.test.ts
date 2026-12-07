import assert from 'node:assert/strict';
import test from 'node:test';
import { plannedOccupiedSlots } from './planned-slot-availability';

const board = [
  { instanceId: 'pronking', ownerId: 'me', lane: 'left', slot: 0 },
  { instanceId: 'staying', ownerId: 'me', lane: 'left', slot: 1 },
  { instanceId: 'opponent', ownerId: 'rival', lane: 'left', slot: 0 },
];

test('a planned move frees the source slot for a later card play', () => {
  const plan = [
    { action: 'move' as const, instance_id: 'pronking', lane: 'middle', slot: 0 },
    { instance_id: 'replacement', lane: 'left', slot: 0 },
  ];

  assert.deepEqual([...plannedOccupiedSlots(board, plan, 'left', 'me', plan.length)], [1, 0]);
  assert.deepEqual([...plannedOccupiedSlots(board, plan, 'middle', 'me', plan.length)], [0]);
});

test('a restored movement draft still allows replacing the source slot', () => {
  const plan = [
    { action: 'move' as const, instance_id: 'pronking', lane: 'middle', slot: 0 },
  ];
  const restoredPlan = JSON.parse(JSON.stringify(plan)) as typeof plan;

  assert.deepEqual([...plannedOccupiedSlots(board, restoredPlan, 'left', 'me', restoredPlan.length)], [1]);
  const replacementPlan = [...restoredPlan, { instance_id: 'replacement', lane: 'left', slot: 0 }];
  assert.deepEqual([...plannedOccupiedSlots(board, replacementPlan, 'left', 'me', replacementPlan.length)], [1, 0]);
});

test('removing a planned move makes its source slot occupied again', () => {
  assert.deepEqual([...plannedOccupiedSlots(board, [], 'left', 'me', 0)], [0, 1]);
});

test('a move later in the plan does not free its slot before that action', () => {
  const plan = [
    { instance_id: 'replacement', lane: 'left', slot: 0 },
    { action: 'move' as const, instance_id: 'pronking', lane: 'middle', slot: 0 },
  ];

  assert.deepEqual([...plannedOccupiedSlots(board, plan, 'left', 'me', 0, 'replacement')], [0, 1]);
});
