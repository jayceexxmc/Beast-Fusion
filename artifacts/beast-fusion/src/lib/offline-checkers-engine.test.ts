import assert from 'node:assert/strict';
import test from 'node:test';
import { createOfflineCheckersPosition, advanceOfflineCheckers } from './offline-checkers-engine';

test('offline Checkers starts with the standard board and legal red moves', () => {
  const position = createOfflineCheckersPosition();
  assert.equal(position.board.length, 64);
  assert.equal(position.board.filter((piece) => piece === 1).length, 12);
  assert.equal(position.board.filter((piece) => piece === 2).length, 12);
  assert.equal(position.turn, 'r');
  assert.equal(position.legal_moves.length, 7);
});

test('offline Checkers records a legal move and local AI response', () => {
  const position = createOfflineCheckersPosition();
  const next = advanceOfflineCheckers(position, position.legal_moves[0]!.path, 'easy', 'r');
  assert.equal(next.outcome, 'playing');
  assert.equal(next.moves.length, 2);
  assert.equal(next.turn, 'r');
  assert.equal(next.board.filter((piece) => piece === 1 || piece === 3).length, 12);
  assert.equal(next.board.filter((piece) => piece === 2 || piece === 4).length, 12);
});

test('offline Checkers enforces mandatory legal paths', () => {
  const position = createOfflineCheckersPosition();
  assert.throws(
    () => advanceOfflineCheckers(position, [49, 40], 'easy', 'r'),
    /not legal/i,
  );
  assert.equal(position.moves.length, 0);
});
