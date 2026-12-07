import assert from 'node:assert/strict';
import { tallyValueAt, shouldTally, tallyStart, slotDigitPhaseAt, slotTallyDuration, SLOT_FIRST_LOCK_MS, SLOT_LOCK_STAGGER_MS, _resetTallyStarts } from './coin-tally';

assert.equal(tallyValueAt(143, 0), 0);
assert.equal(tallyValueAt(143, 1700), 143);
assert.equal(tallyValueAt(143, 99999), 143);
assert.equal(tallyValueAt(-12, 500), -12);
assert.equal(tallyValueAt(0, 500), 0);
assert.equal(shouldTally(1.5), false);
assert.equal(shouldTally(Number.MAX_SAFE_INTEGER + 2), false);
let prev = 0;
for (let t = 0; t <= 1800; t += 16) { const v = tallyValueAt(987654, t); assert.ok(Number.isInteger(v) && v >= prev && v <= 987654); prev = v; }
assert.equal(prev, 987654);
assert.equal(slotDigitPhaseAt(0, 0), 'idle');
assert.equal(slotDigitPhaseAt(SLOT_FIRST_LOCK_MS - 1, 0), 'rolling');
assert.equal(slotDigitPhaseAt(SLOT_FIRST_LOCK_MS, 0), 'locked', 'ones lock first');
assert.equal(slotDigitPhaseAt(SLOT_FIRST_LOCK_MS, 1), 'rolling', 'tens keep spinning after ones stop');
assert.equal(slotDigitPhaseAt(SLOT_FIRST_LOCK_MS + SLOT_LOCK_STAGGER_MS, 1), 'locked');
assert.equal(slotTallyDuration(1000), SLOT_FIRST_LOCK_MS + SLOT_LOCK_STAGGER_MS * 3);
assert.equal(slotTallyDuration(0), 0);
_resetTallyStarts();
assert.equal(tallyStart('a', 10), 10);
assert.equal(tallyStart('a', 500), 10);
console.log('coin-tally tests passed');
