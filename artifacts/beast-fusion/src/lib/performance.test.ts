import assert from 'node:assert/strict';
import { createAsyncCache, createRefreshQueue } from './performance';

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

let now = 0, calls = 0;
const cache = createAsyncCache<string, string>(100, 2, () => now);
const first = deferred<string>();
const pending = cache.get('private-image', () => { calls++; return first.promise; });
const duplicate = cache.get('private-image', () => { calls++; return Promise.resolve('wrong'); });
first.resolve('signed-art');
assert.equal(await pending, 'signed-art'); assert.equal(await duplicate, 'signed-art'); assert.equal(calls, 1);
assert.equal(await cache.get('private-image', async () => 'wrong'), 'signed-art');
now = 101;
assert.equal(await cache.get('private-image', async () => 'renewed'), 'renewed');
cache.delete('private-image');
assert.equal(await cache.get('private-image', async () => 'force-refreshed'), 'force-refreshed');
await cache.get('b', async () => 'b'); await cache.get('c', async () => 'c');
assert.equal(await cache.get('private-image', async () => 'evicted-and-reloaded'), 'evicted-and-reloaded');
await assert.rejects(cache.get('failed', async () => { throw Error('not authorized'); }));
assert.equal(await cache.get('failed', async () => 'retry-success'), 'retry-success');
// Logging out must invalidate both cached and still-pending old-account URLs.
const old = deferred<string>();
const oldRequest = cache.get('old-user', () => old.promise);
await tick(); cache.clear();
const nextUser = cache.get('old-user', async () => 'new-user-url');
old.resolve('old-user-url'); await oldRequest;
assert.equal(await nextUser, 'new-user-url');
assert.equal(await cache.get('old-user', async () => 'wrong'), 'new-user-url');

const reads = [deferred<number>(), deferred<number>()];
const values: number[] = []; const errors: unknown[] = [];
let count = 0;
const queue = createRefreshQueue(() => reads[count++]!.promise, value => values.push(value), error => errors.push(error));
const refresh = queue.request();
for (let i = 0; i < 20; i++) queue.request();
await tick(); assert.equal(count, 1);
// Multiple real-time events arriving during that read need just one follow-up.
queue.request(true); queue.request(true); reads[0]!.resolve(1);
await tick(); assert.equal(count, 2);
reads[1]!.resolve(2); await refresh;
assert.deepEqual(values, [1, 2]); assert.deepEqual(errors, []);
const stale = deferred<number>();
const oldRoom = createRefreshQueue(() => stale.promise, value => values.push(value), error => errors.push(error));
const staleRequest = oldRoom.request(); await tick(); oldRoom.dispose(); stale.resolve(999); await staleRequest;
await oldRoom.request(true); assert.deepEqual(values, [1, 2]);
let fail = true;
const recovery = createRefreshQueue(async () => { if (fail) throw Error('offline'); return 3; }, value => values.push(value), error => errors.push(error));
await recovery.request(); assert.equal(errors.length, 1);
fail = false; await recovery.request(); assert.deepEqual(values, [1, 2, 3]);
console.log('PASS performance: concurrent artwork deduplication, reuse, expiry, bounded eviction, retry, auth-scope invalidation, serialized polling, trailing realtime update, unmount safety and reconnect recovery.');
