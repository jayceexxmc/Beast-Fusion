import assert from 'node:assert/strict';
import test from 'node:test';
import { partitionBibleTriviaOutbox, startAfterPendingBibleTriviaSync } from './bible-trivia-offline-sync';

test('already-receipted Bible Trivia completions are not replayed', () => {
  const entries = [
    { id: 'pending', game: 'bible-trivia' },
    { id: 'synced', game: 'bible-trivia', receipt: { settled: true } },
    { id: 'other-game', game: 'chess', receipt: { settled: true } },
  ];

  const result = partitionBibleTriviaOutbox(entries);
  assert.deepEqual(result.pending.map((entry) => entry.id), ['pending']);
  assert.deepEqual(result.synced.map((entry) => entry.id), ['synced']);
});

test('a rejected saved result lets Bible Trivia continue online without deleting it', async () => {
  let startedOnline = false;
  const result = await startAfterPendingBibleTriviaSync(
    async () => { throw Object.assign(new Error('Send a valid prepared Bible Trivia result'), { status: 400 }); },
    async () => {
      startedOnline = true;
      return { status: 'playing' };
    },
  );

  assert.equal(startedOnline, true);
  assert.deepEqual(result, { mode: 'online', state: { status: 'playing' } });
});

test('non-validation sync failures still prevent a misleading offline fallback', async () => {
  let startedOnline = false;
  await assert.rejects(
    startAfterPendingBibleTriviaSync(
      async () => { throw Object.assign(new Error('Service unavailable'), { status: 503 }); },
      async () => {
        startedOnline = true;
        return { status: 'playing' };
      },
    ),
    /Service unavailable/,
  );
  assert.equal(startedOnline, false);
});
