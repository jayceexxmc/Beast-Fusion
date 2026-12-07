import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertComplexOfflineCompletionConfirmed,
  canUseComplexOfflineSession,
  syncComplexOfflineBatch,
} from './offline-complex-mode';

test('offline bot sessions exclude Roguelite ruleset states', () => {
  assert.equal(canUseComplexOfflineSession({ ruleset: 'standard' }), true);
  assert.equal(canUseComplexOfflineSession({ ruleset: 'roguelite' }), false);
  assert.equal(canUseComplexOfflineSession(null), true);
});

test('a bot result is acknowledged only after the server marks the match complete', () => {
  assert.doesNotThrow(() => assertComplexOfflineCompletionConfirmed({
    match: { status: 'complete' },
  }));
});

test('a server forfeit does not acknowledge or discard a locally completed bot result', () => {
  assert.throws(
    () => assertComplexOfflineCompletionConfirmed({ match: { status: 'forfeited' } }),
    /finished board remains saved locally/,
  );
});

test('an incomplete server response does not acknowledge a completed bot result', () => {
  assert.throws(
    () => assertComplexOfflineCompletionConfirmed({ match: { status: 'planning' } }),
    /did not confirm this bot match as complete/,
  );
});

test('one failed upload stays pending without preventing later completed bot results from syncing', async () => {
  const attempted: string[] = [];
  const report = await syncComplexOfflineBatch(
    [{ id: 'stuck' }, { id: 'later-success' }],
    (session) => session.id,
    async (session) => {
      attempted.push(session.id);
      if (session.id === 'stuck') throw new Error('The saved match is out of sync.');
      return { match: { id: session.id, status: 'complete' } };
    },
  );

  assert.deepEqual(attempted, ['stuck', 'later-success']);
  assert.deepEqual(report.settled, [{ match: { id: 'later-success', status: 'complete' } }]);
  assert.deepEqual(report.failures, [{
    matchId: 'stuck',
    message: 'The saved match is out of sync.',
  }]);
});
