import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMPLEX_BATTLE_SLOTS_PER_PAGE,
  complexBattlefieldBaseCapacity,
  complexFirstOpenSlot,
  complexLaneHasPageContent,
  complexLanePageCount,
  complexLanePageSlots,
  complexSlotPageFor,
} from './battlefield-layout';

test('battlefield keeps four stable 2×2 slots visible per page', () => {
  assert.equal(COMPLEX_BATTLE_SLOTS_PER_PAGE, 4);
  assert.deepEqual(complexLanePageSlots(0), [0, 1, 2, 3]);
  assert.deepEqual(complexLanePageSlots(1), [4, 5, 6, 7]);
  assert.deepEqual(complexLanePageSlots(2), [8, 9, 10, 11]);
  assert.equal(complexSlotPageFor(0), 0);
  assert.equal(complexSlotPageFor(3), 0);
  assert.equal(complexSlotPageFor(4), 1);
  assert.equal(complexSlotPageFor(7), 1);
});

test('drop targets prefer an available slot on the visible lane page', () => {
  assert.equal(complexFirstOpenSlot(5, [0, 1, 2, 3], 1), 4);
  assert.equal(complexFirstOpenSlot(5, [0, 1, 2, 3], 0), 4);
  assert.equal(complexFirstOpenSlot(8, [0, 1, 2, 3, 4, 5], 1), 6);
  assert.equal(complexFirstOpenSlot(5, [0, 1, 2, 3, 4], 1), -1);
});

test('base board fits 24 cards and expanded lanes paginate without clipping', () => {
  assert.equal(complexBattlefieldBaseCapacity(), 24);
  assert.equal(complexLanePageCount(4, 4), 1);
  assert.equal(complexLanePageCount(5, 4), 2);
  assert.equal(complexLanePageCount(8, 7), 2);
  assert.equal(complexLanePageCount(9, 4), 3);
});

test('opponent stays on the first page unless their slots or cards use the selected page', () => {
  assert.equal(complexLaneHasPageContent(0, 4), true);
  assert.equal(complexLaneHasPageContent(1, 4), false);
  assert.equal(complexLaneHasPageContent(1, 6), true);
  assert.equal(complexLaneHasPageContent(1, 4, [4]), true);
});
