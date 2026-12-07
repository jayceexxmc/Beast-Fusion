import assert from 'node:assert/strict';
import { createAuthFetch, withSessionRestoreDeadline } from './auth-request';

await assert.rejects(withSessionRestoreDeadline(() => new Promise(() => {}), 10), /sign-in could not be restored/);
assert.equal(await withSessionRestoreDeadline(async () => null, 10), null, 'Signed-out sessions must resolve normally');
const session = { user: { id: 'test-user' } };
assert.equal(await withSessionRestoreDeadline(async () => session, 10), session, 'Preserve restored sessions');
await assert.rejects(withSessionRestoreDeadline(async () => { throw Error('offline'); }, 10), /offline/);
await assert.rejects(withSessionRestoreDeadline(() => { throw Error('storage blocked'); }, 10), /storage blocked/);
let finishLate!: (value: string) => void;
await assert.rejects(withSessionRestoreDeadline(() => new Promise<string>(resolve => { finishLate = resolve; }), 10));
finishLate('too late');
assert.equal(await withSessionRestoreDeadline(async () => 'retry succeeded', 10), 'retry succeeded');

let seenSignal: AbortSignal | null | undefined;
const hangingFetch: typeof fetch = async (_input, init) => {
  seenSignal = init?.signal;
  return new Promise((_resolve, reject) => {
    const abort = () => reject(new DOMException('Request aborted', 'AbortError'));
    if (init?.signal?.aborted) abort();
    else init?.signal?.addEventListener('abort', abort, { once: true });
  });
};
await assert.rejects(createAuthFetch(hangingFetch, 10)('https://example.test/auth/v1/token'), { name: 'AbortError' });
assert.equal(seenSignal?.aborted, true, 'Stalled token refresh must release its network request');
const cancellation = new AbortController();
const pending = createAuthFetch(hangingFetch, 1000)('https://example.test/auth/v1/user', { signal: cancellation.signal });
cancellation.abort();
await assert.rejects(pending, { name: 'AbortError' });
const alreadyCancelled = createAuthFetch(hangingFetch)('https://example.test/auth/v1/user', { signal: cancellation.signal });
await assert.rejects(alreadyCancelled, { name: 'AbortError' });
const originalInit = { signal: new AbortController().signal };
await createAuthFetch(async (_input, init) => {
  assert.equal(init, originalInit, 'Do not alter database or upload requests');
  return new Response('ok');
}, 1)('https://example.test/storage/v1/object', originalInit);
const response = await createAuthFetch(async () => new Response('recovered'))('https://example.test/auth/v1/token');
assert.equal(await response.text(), 'recovered', 'A later healthy retry must succeed');
console.log('PASS auth startup: hanging/rejected restoration, signed-in/out results, late resolution, retry, bounded refresh, caller cancellation, and non-auth isolation.');
