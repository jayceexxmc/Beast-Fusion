import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addOfflineWordRushTile,
  calculateOfflineWordRushCoins,
  createOfflineWordRushRound,
  offlineWordRushDraft,
  refreshOfflineWordRushBoard,
  submitOfflineWordRushWord,
} from './offline-word-rush-engine';

test('offline Word Rush creates a valid 6×6 board and a timed local round', () => {
  const round = createOfflineWordRushRound('round-1', 1234, () => 0.5);
  assert.equal(round.board.length, 36);
  assert.equal(round.durationSeconds, 120);
  assert.equal(round.startedAt, 1234);
  assert.equal(round.foundWords.length, 0);
});

test('offline Word Rush builds a path from adjacent tiles and allows undo', () => {
  const round = { ...createOfflineWordRushRound('round-2'), board: ['C', 'A', 'T', ...Array(33).fill('E')] };
  const cat = addOfflineWordRushTile(
    addOfflineWordRushTile(addOfflineWordRushTile(round, 0), 1),
    2,
  );
  assert.equal(offlineWordRushDraft(cat), 'cat');
  assert.deepEqual(addOfflineWordRushTile(cat, 1).draftPath, [0, 1]);
  assert.deepEqual(addOfflineWordRushTile(round, 35).draftPath, [35]);
  assert.deepEqual(addOfflineWordRushTile(round, -1).draftPath, []);
});

test('offline Word Rush validates a word locally and prevents duplicate board entries', () => {
  const round = {
    ...createOfflineWordRushRound('round-3'),
    board: ['C', 'A', 'T', ...Array(33).fill('E')],
    draftPath: [0, 1, 2],
  };
  const submitted = submitOfflineWordRushWord(round, []);
  assert.equal(submitted.ok, true);
  if (!submitted.ok) return;
  assert.equal(submitted.word, 'cat');
  assert.deepEqual(submitted.round.foundWords, ['cat']);
  assert.deepEqual(submitted.round.currentBoardWords, ['cat']);
  assert.deepEqual(submitOfflineWordRushWord({ ...submitted.round, draftPath: [0, 1, 2] }, []), {
    ok: false,
    reason: 'already-on-board',
  });
});

test('offline Word Rush keeps its one-time refresh and adds the existing full-board bonus', () => {
  const round = {
    ...createOfflineWordRushRound('round-4'),
    foundWords: ['cat'],
    clearedBoardCount: 1,
  };
  assert.equal(calculateOfflineWordRushCoins(round), 1004);
  const refreshed = refreshOfflineWordRushBoard(round, () => 0.5);
  assert.ok(refreshed);
  assert.equal(refreshed.manualRefreshUsed, true);
  assert.equal(refreshOfflineWordRushBoard(refreshed, () => 0.5), null);
});

