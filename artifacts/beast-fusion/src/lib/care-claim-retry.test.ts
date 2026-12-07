import assert from 'node:assert/strict';
import test from 'node:test';
import { CARE_CLAIM_RETRY_MESSAGE, retryCareClaimRpc } from './care-claim-retry';

test('retries a busy claim with the same request identity', async () => {
  const requestIds: string[] = [];
  const delays: number[] = [];
  let attempts = 0;
  const requestId = 'c2500000-0000-0000-0000-000000000001';

  const result = await retryCareClaimRpc(async () => {
    requestIds.push(requestId);
    attempts += 1;
    if (attempts === 1) {
      return { data: null, error: { code: 'ACTION_REJECTED', status: 429, message: 'Busy' } };
    }
    return { data: { claimed: true }, error: null };
  }, async (milliseconds) => { delays.push(milliseconds); });

  assert.deepEqual(result, { data: { claimed: true }, error: null });
  assert.deepEqual(requestIds, [requestId, requestId]);
  assert.deepEqual(delays, [400]);
});

test('recovers when the first response is lost after a claim may have committed', async () => {
  const requestIds: string[] = [];
  let attempts = 0;
  const requestId = 'c2500000-0000-0000-0000-000000000002';

  const result = await retryCareClaimRpc(async () => {
    requestIds.push(requestId);
    attempts += 1;
    if (attempts === 1) throw new TypeError('fetch failed');
    return { data: { receipt: 'same claim' }, error: null };
  }, async () => undefined);

  assert.deepEqual(result, { data: { receipt: 'same claim' }, error: null });
  assert.deepEqual(requestIds, [requestId, requestId]);
});

test('does not retry an ineligible or stale level claim', async () => {
  let attempts = 0;

  const result = await retryCareClaimRpc(async () => {
    attempts += 1;
    return { data: null, error: { code: 'P0001', status: 400, message: 'This level is not ready.' } };
  }, async () => undefined);

  assert.equal(attempts, 1);
  assert.equal(result.error?.code, 'P0001');
});

test('shows a progress-safe recovery message after transient retries are exhausted', async () => {
  let attempts = 0;
  const delays: number[] = [];

  await assert.rejects(
    retryCareClaimRpc(async () => {
      attempts += 1;
      return { data: null, error: { code: 'ACTION_REJECTED', status: 429, message: 'Busy' } };
    }, async (milliseconds) => { delays.push(milliseconds); }),
    (error: unknown) => error instanceof Error && error.message === CARE_CLAIM_RETRY_MESSAGE,
  );

  assert.equal(attempts, 5);
  assert.deepEqual(delays, [400, 800, 1_600, 3_200]);
  assert.match(CARE_CLAIM_RETRY_MESSAGE, /retrying uses the same request/i);
  assert.match(CARE_CLAIM_RETRY_MESSAGE, /will not award the same level twice/i);
});

test('does not retry a permanent SQL error returned as HTTP 503', async () => {
  let attempts = 0;
  const result = await retryCareClaimRpc(async () => {
    attempts += 1;
    return { data: null, error: { code: '42702', status: 503, message: 'Ambiguous column reference' } };
  }, async () => undefined);

  assert.equal(attempts, 1);
  assert.equal(result.error?.code, '42702');
});
