import assert from 'node:assert/strict';
import test from 'node:test';
import { isRetryableTrophyError, retryTrophyRequest } from './trophy-retry';

test('trophy requests retry a statement timeout once and return the receipt', async () => {
  let calls = 0;
  const receipt = await retryTrophyRequest(async () => {
    calls += 1;
    if (calls === 1) throw Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
    return { trophy: 'receipt' };
  }, async () => {});

  assert.deepEqual(receipt, { trophy: 'receipt' });
  assert.equal(calls, 2);
});

test('trophy requests retry transient network errors up to three attempts', async () => {
  let calls = 0;
  const receipt = await retryTrophyRequest(async () => {
    calls += 1;
    if (calls < 3) throw Object.assign(new Error('temporary network error'), { status: 503 });
    return 'ok';
  }, async () => {});
  assert.equal(receipt, 'ok');
  assert.equal(calls, 3);
});

test('trophy requests do not retry expected purchase errors', async () => {
  let calls = 0;
  await assert.rejects(() => retryTrophyRequest(async () => {
    calls += 1;
    throw Object.assign(new Error('not enough coins'), { code: 'P0001', status: 400 });
  }, async () => {}), /not enough coins/);
  assert.equal(calls, 1);
  assert.equal(isRetryableTrophyError(new Error('The machine has no active prizes')), false);
});

test('trophy requests stop after three transient failures', async () => {
  let calls = 0;
  await assert.rejects(() => retryTrophyRequest(async () => {
    calls += 1;
    throw Object.assign(new Error('temporary network error'), { status: 503 });
  }, async () => {}), /temporary network error/);
  assert.equal(calls, 3);
});
