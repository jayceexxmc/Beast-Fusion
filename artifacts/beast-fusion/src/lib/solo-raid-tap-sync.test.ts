import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isCurrentSoloRaidTapAttempt,
  SoloRaidTapSyncTimeoutError,
  withSoloRaidTapTimeout,
  type SoloRaidTapBatch,
} from './solo-raid-tap-sync';

const batch = (): SoloRaidTapBatch => ({
  requestId: 'retry-safe-request',
  denId: 'den-1',
  taps: 4,
  attempt: 0,
});

test('a successful tap sync returns its server receipt', async () => {
  const receipt = { den_id: 'den-1', taps: 4, damage: 400, already_applied: false };
  assert.deepEqual(await withSoloRaidTapTimeout(async () => receipt, 100), receipt);
});

test('retry after timeout can safely accept the already-applied receipt with the same request id', async () => {
  const tapBatch = batch();
  const sentRequestIds: string[] = [];
  tapBatch.attempt += 1;
  const timedOutAttempt = tapBatch.attempt;
  let resolveFirst!: () => void;
  const firstRequest = withSoloRaidTapTimeout(() => {
    sentRequestIds.push(tapBatch.requestId);
    return new Promise<void>((resolve) => { resolveFirst = resolve; });
  }, 5);
  await assert.rejects(firstRequest, SoloRaidTapSyncTimeoutError);

  tapBatch.attempt += 1;
  const retryAttempt = tapBatch.attempt;
  const retryReceipt = {
    den_id: tapBatch.denId,
    taps: tapBatch.taps,
    damage: 400,
    already_applied: true,
  };
  const received = await withSoloRaidTapTimeout(async () => {
    sentRequestIds.push(tapBatch.requestId);
    return retryReceipt;
  }, 100);
  resolveFirst();

  assert.deepEqual(sentRequestIds, ['retry-safe-request', 'retry-safe-request']);
  assert.deepEqual(received, retryReceipt);
  assert.equal(isCurrentSoloRaidTapAttempt(tapBatch, tapBatch, timedOutAttempt), false);
  assert.equal(isCurrentSoloRaidTapAttempt(tapBatch, tapBatch, retryAttempt), true);
  assert.equal(isCurrentSoloRaidTapAttempt(null, tapBatch, retryAttempt), false);
});

test('offline failure retains the same batch identity for a successful retry', async () => {
  const tapBatch = batch();
  const sentRequestIds: string[] = [];
  await assert.rejects(withSoloRaidTapTimeout(() => {
    sentRequestIds.push(tapBatch.requestId);
    return Promise.reject(new Error('offline'));
  }, 100), /offline/);

  const receipt = { den_id: tapBatch.denId, taps: tapBatch.taps, damage: 400, already_applied: false };
  const retried = await withSoloRaidTapTimeout(async () => {
    sentRequestIds.push(tapBatch.requestId);
    return receipt;
  }, 100);

  assert.deepEqual(sentRequestIds, ['retry-safe-request', 'retry-safe-request']);
  assert.deepEqual(retried, receipt);
});
