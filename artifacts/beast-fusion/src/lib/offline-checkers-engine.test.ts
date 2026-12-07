import assert from 'node:assert/strict';
import test from 'node:test';
import type { CheckersPosition } from './checkers-db';
import { createOfflineCheckersPosition, advanceOfflineCheckers } from './offline-checkers-engine';

function positionWithBoard(board: number[]): CheckersPosition {
  return {
    ...createOfflineCheckersPosition(),
    board,
    legal_moves: [],
    repetitions: {},
  };
}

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

test('offline Checkers requires a capture when any piece can jump', () => {
  const board = Array.from({ length: 64 }, () => 0);
  board[33] = 1;
  board[26] = 2;
  board[37] = 1;
  assert.throws(
    () => advanceOfflineCheckers(positionWithBoard(board), [37, 30], 'easy', 'r'),
    /not legal/i,
  );
});

test('offline Checkers requires the full multi-jump path before saving', () => {
  const board = Array.from({ length: 64 }, () => 0);
  board[49] = 1;
  board[42] = 2;
  board[26] = 2;
  assert.throws(
    () => advanceOfflineCheckers(positionWithBoard(board), [49, 35], 'easy', 'r'),
    /not legal/i,
  );
  const finished = advanceOfflineCheckers(positionWithBoard(board), [49, 35, 17], 'easy', 'r');
  assert.equal(finished.outcome, 'win');
  assert.deepEqual(finished.board.slice(0, 64).filter((piece) => piece === 2 || piece === 4), []);
});
