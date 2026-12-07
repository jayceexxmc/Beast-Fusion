import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess } from 'chess.js';
import type { ChessPosition } from './chess-db';
import { advanceOfflineChess } from './offline-chess-engine';

function initialPosition(): ChessPosition {
  const chess = new Chess();
  return {
    fen: chess.fen(),
    moves: [],
    turn: 'w',
    check: false,
    legal_moves: chess.moves({ verbose: true }).map(({ from, to }) => ({ from, to })),
    outcome: 'playing',
    reason: '',
    last_move: null,
  };
}

test('offline Chess applies a legal human move and a local bot reply', () => {
  const next = advanceOfflineChess(initialPosition(), 'easy', 'w', { from: 'e2', to: 'e4' });
  assert.equal(next.outcome, 'playing');
  assert.equal(next.moves.length, 2);
  assert.equal(next.turn, 'w');
  assert.equal(next.fen.split(' ')[1], 'w');
});

test('offline Chess rejects illegal moves without changing the saved position', () => {
  const initial = initialPosition();
  assert.throws(
    () => advanceOfflineChess(initial, 'easy', 'w', { from: 'e2', to: 'e5' }),
    /not legal/i,
  );
  assert.deepEqual(initial.moves, []);
  assert.equal(initial.outcome, 'playing');
});

test('offline Chess resignation is recorded without a move', () => {
  const initial = initialPosition();
  const resigned = advanceOfflineChess(initial, 'normal', 'w', undefined, true);
  assert.equal(resigned.outcome, 'resigned');
  assert.equal(resigned.moves.length, 0);
});
