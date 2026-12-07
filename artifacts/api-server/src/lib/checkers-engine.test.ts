import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceCheckers, applyCheckersMove, botMove, legalMoves, startCheckers, type Position, type Difficulty } from './checkers-engine';
const fixture = (pieces: Record<number, number>, extra: Partial<Position> = {}): Position => {
  const board = Array(64).fill(0); for (const [at, p] of Object.entries(pieces)) board[Number(at)] = p;
  return { board, turn: 'r', moves: [], quiet: 0, repetitions: {}, outcome: 'playing', reason: '', legal_moves: legalMoves(board, 'r'), ...extra };
};
test('24-piece starting layout, playable dark squares, red first, bot opens for black', () => {
  const p = startCheckers('easy', 'r');
  assert.equal(p.board.filter(Boolean).length, 24); assert.equal(p.legal_moves.length, 7);
  p.board.forEach((piece, at) => { if (piece) assert.equal((Math.floor(at / 8) + at % 8) % 2, 1); });
  const b = startCheckers('normal', 'b'); assert.equal(b.turn, 'b'); assert.equal(b.moves.length, 1);
});
test('mandatory complete capture chains; partial chains and step moves rejected', () => {
  const p = fixture({ 42: 1, 33: 2, 17: 2, 54: 1 });
  assert.deepEqual(p.legal_moves, [{ path: [42, 24, 10], captures: [33, 17] }]);
  assert.throws(() => advanceCheckers(p, [42, 24], 'normal', 'r'));
  assert.throws(() => advanceCheckers(p, [54, 45], 'normal', 'r'));
  const n = advanceCheckers(p, [42, 24, 10], 'normal', 'r');
  assert.equal(n.outcome, 'win'); assert.equal(n.board[33], 0); assert.equal(n.board[17], 0);
});
test('black double-jump removes both captured pieces from the final position', () => {
  const p = fixture({ 17: 2, 26: 1, 44: 1 }, { turn: 'b' });
  p.legal_moves = legalMoves(p.board, 'b');
  assert.deepEqual(p.legal_moves, [{ path: [17, 35, 53], captures: [26, 44] }]);

  const n = advanceCheckers(p, [17, 35, 53], 'easy', 'b');
  assert.equal(n.outcome, 'win');
  assert.equal(n.board[17], 0);
  assert.equal(n.board[26], 0, 'first captured piece should be removed');
  assert.equal(n.board[44], 0, 'second captured piece should be removed');
  assert.equal(n.board[53], 2, 'the black piece should finish on its final landing square');

  const incompleteCaptureRecord = applyCheckersMove(p.board, { path: [17, 35, 53], captures: [26] });
  assert.equal(incompleteCaptureRecord[26], 0);
  assert.equal(incompleteCaptureRecord[44], 0, 'the path itself must remove every jumped piece even if capture metadata is incomplete');
});
test('men cannot capture backward; kings can; promotion terminates capture turn', () => {
  assert(legalMoves(fixture({ 8: 1, 17: 2 }).board, 'r').every(m => !m.captures.length));
  assert.deepEqual(legalMoves(fixture({ 8: 3, 17: 2 }).board, 'r')[0].path, [8, 26]);
  assert.deepEqual(legalMoves(fixture({ 17: 1, 10: 2, 12: 2 }).board, 'r')[0].path, [17, 3]);
  const n = advanceCheckers(fixture({ 17: 1, 10: 2, 12: 2 }), [17, 3], 'easy', 'r');
  assert.equal(n.board[3], 3); assert.equal(n.moves[0].captures.length, 1);
});
test('quiet-move and repetition draws finish before another bot action', () => {
  const p = fixture({ 42: 3, 14: 4 }, { quiet: 79 });
  const n = advanceCheckers(p, [42, 33], 'normal', 'r'); assert.equal(n.outcome, 'draw'); assert.equal(n.moves.length, 1);
  const b = p.board.slice(); b[42] = 0; b[33] = 3;
  const repeat = advanceCheckers({ ...p, quiet: 0, repetitions: { [b.join('') + 'b']: 2 } }, [42, 33], 'easy', 'r');
  assert.equal(repeat.outcome, 'draw');
});
test('bot surrenders with one piece against two or more, and two against five or more', () => {
  const twoVsFive = advanceCheckers(fixture({ 40: 1, 42: 1, 44: 1, 46: 1, 33: 1, 8: 2, 10: 2 }), [44, 35], 'easy', 'r');
  assert.equal(twoVsFive.outcome, 'win');
  assert.match(twoVsFive.reason, /surrendered/i);
  assert.equal(twoVsFive.moves.length, 1, 'the bot should concede before making another move');
  assert.deepEqual(twoVsFive.legal_moves, []);

  const twoVsFour = advanceCheckers(fixture({ 40: 1, 42: 1, 44: 1, 46: 1, 8: 2, 10: 2 }), [44, 35], 'easy', 'r');
  assert.equal(twoVsFour.outcome, 'playing', 'two bot pieces against four is not yet the surrender threshold');
  assert.equal(twoVsFour.moves.length, 2);

  const oneVsTwo = advanceCheckers(fixture({ 40: 1, 42: 1, 8: 2 }), [40, 33], 'normal', 'r');
  assert.equal(oneVsTwo.outcome, 'win');
  assert.match(oneVsTwo.reason, /one piece left/i);

  const oneVsOne = advanceCheckers(fixture({ 40: 1, 8: 2 }), [40, 33], 'normal', 'r');
  assert.equal(oneVsOne.outcome, 'playing', 'one bot piece against one player piece continues');
});
test('all difficulties make legal moves through complete games for either side', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as Difficulty[]) for (const color of ['r', 'b'] as const) {
    let p = startCheckers(difficulty, color), turns = 0;
    while (p.outcome === 'playing' && turns++ < 301) {
      const m = botMove(p.board, color, difficulty);
      assert(p.legal_moves.some(l => JSON.stringify(l.path) === JSON.stringify(m.path)));
      p = advanceCheckers(p, m.path, difficulty, color); assert.equal(p.board.length, 64);
      assert(p.board.every(n => n >= 0 && n <= 4));
      assert(p.board.filter(Boolean).length <= 24);
      if (p.outcome === 'playing') assert.equal(p.turn, color);
    }
    assert.notEqual(p.outcome, 'playing');
  }
});
