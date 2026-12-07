import assert from 'node:assert/strict';
import test from 'node:test';
import { parseStoredOpenCrateRequest } from './crate-batch-recovery';

const batchId = '10000000-0000-4000-8000-000000000001';
const requestIds = [
  '20000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000002',
  '20000000-0000-4000-8000-000000000003',
];

test('parses a complete graded-pack batch while retaining its original IDs', () => {
  const result = parseStoredOpenCrateRequest(JSON.stringify({
    id: batchId,
    quantity: 3,
    skipAnimation: false,
    crate: 'graded_card',
    requestIds,
  }), 'wild');

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.request.crate, 'graded_card');
    assert.equal(result.request.quantity, 3);
    assert.deepEqual(result.request.requestIds, requestIds);
  }
});

test('keeps the legacy single-opening ID stable', () => {
  const result = parseStoredOpenCrateRequest(batchId, 'graded_card');

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.request.quantity, 1);
    assert.deepEqual(result.request.requestIds, [batchId]);
  }
});

test('keeps older parent-ID batches resumable without inventing child IDs', () => {
  const result = parseStoredOpenCrateRequest(JSON.stringify({
    id: batchId,
    quantity: 3,
    crate: 'graded_card',
  }), 'wild');

  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.request.requestIds, undefined);
});

test('rejects malformed, incomplete, duplicate, or non-UUID request IDs', () => {
  const malformed = parseStoredOpenCrateRequest('{broken', 'wild');
  const incomplete = parseStoredOpenCrateRequest(JSON.stringify({
    id: batchId, quantity: 3, crate: 'graded_card', requestIds: requestIds.slice(0, 2),
  }), 'wild');
  const duplicate = parseStoredOpenCrateRequest(JSON.stringify({
    id: batchId, quantity: 3, crate: 'graded_card', requestIds: [requestIds[0], requestIds[0], requestIds[2]],
  }), 'wild');
  const invalidId = parseStoredOpenCrateRequest(JSON.stringify({
    id: batchId, quantity: 3, crate: 'graded_card', requestIds: ['not-a-uuid', ...requestIds.slice(1)],
  }), 'wild');

  assert.equal(malformed.ok, false);
  assert.equal(incomplete.ok, false);
  assert.equal(duplicate.ok, false);
  assert.equal(invalidId.ok, false);
});

test('rejects a quantity that cannot be safely resumed', () => {
  const result = parseStoredOpenCrateRequest(JSON.stringify({
    id: batchId, quantity: 12, crate: 'graded_card', requestIds,
  }), 'wild');

  assert.equal(result.ok, false);
});
