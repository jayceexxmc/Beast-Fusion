import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPublicLobbyLoader } from './public-lobby-loader';

type Room = { id: string };
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test('public room loader settles successfully with a clear empty list', async () => {
  const loader = createPublicLobbyLoader<Room>(async () => [], errorMessage);
  assert.deepEqual(loader.getSnapshot(), { rooms: null, error: '', loading: true });

  await loader.load();

  assert.deepEqual(loader.getSnapshot(), { rooms: [], error: '', loading: false });
});

test('overlapping refreshes share one request and replace rather than append rooms', async () => {
  const pending = deferred<Room[]>();
  let calls = 0;
  const loader = createPublicLobbyLoader<Room>(() => { calls += 1; return pending.promise; }, errorMessage);

  const first = loader.load();
  const repeated = loader.load();
  assert.equal(first, repeated);
  await Promise.resolve();
  assert.equal(calls, 1);

  pending.resolve([{ id: 'new-room' }]);
  await first;
  assert.deepEqual(loader.getSnapshot(), {
    rooms: [{ id: 'new-room' }],
    error: '',
    loading: false,
  });
});

test('a failed refresh keeps the last good list visible and a retry replaces it', async () => {
  let next: Promise<Room[]> = Promise.resolve([{ id: 'old-room' }]);
  const loader = createPublicLobbyLoader<Room>(() => next, errorMessage);
  await loader.load();

  next = Promise.reject(new Error('temporary network failure'));
  await loader.load();
  assert.deepEqual(loader.getSnapshot(), {
    rooms: [{ id: 'old-room' }],
    error: 'temporary network failure',
    loading: false,
  });

  next = Promise.resolve([{ id: 'fresh-room' }]);
  await loader.load();
  assert.deepEqual(loader.getSnapshot(), {
    rooms: [{ id: 'fresh-room' }],
    error: '',
    loading: false,
  });
});
