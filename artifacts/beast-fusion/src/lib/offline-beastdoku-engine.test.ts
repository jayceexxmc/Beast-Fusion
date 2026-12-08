import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkOfflineBeastdokuBoard,
  countOfflineBeastdokuSolutions,
  generateOfflineBeastdoku,
  offlineBeastdokuCandidates,
  offlineBeastdokuCheckLimit,
  offlineBeastdokuIsSolved,
  validOfflineBeastdokuBoard,
} from './offline-beastdoku-engine';

function assertSolvedGrid(board: number[], size: 6 | 9) {
  const boxRows = size === 6 ? 2 : 3;
  const boxCols = size / boxRows;
  const expected = Array.from({ length: size }, (_, index) => index + 1);
  const check = (cells: number[]) => assert.deepEqual([...new Set(cells)].sort((a, b) => a - b), expected);
  for (let index = 0; index < size; index += 1) {
    check(Array.from({ length: size }, (_, column) => board[index * size + column]!));
    check(Array.from({ length: size }, (_, row) => board[row * size + index]!));
  }
  for (let row = 0; row < size; row += boxRows) {
    for (let column = 0; column < size; column += boxCols) {
      check(Array.from({ length: size }, (_, offset) =>
        board[(row + Math.floor(offset / boxCols)) * size + column + offset % boxCols]!));
    }
  }
}

function assertNormalBlockMinimum(board: number[]) {
  for (let row = 0; row < 9; row += 3) {
    for (let column = 0; column < 9; column += 3) {
      let clues = 0;
      for (let rowOffset = 0; rowOffset < 3; rowOffset += 1) {
        for (let columnOffset = 0; columnOffset < 3; columnOffset += 1) {
          if (board[(row + rowOffset) * 9 + column + columnOffset]) clues += 1;
        }
      }
      assert.ok(clues >= 4, `Puzzle block at ${row},${column} has only ${clues} clues.`);
    }
  }
}

test('offline generator preserves the three online difficulty formats and produces unique solutions', () => {
  const seen = new Set<string>();
  for (const difficulty of ['easiest', 'easy', 'normal'] as const) {
    const puzzle = generateOfflineBeastdoku(difficulty);
    const size = difficulty === 'easiest' ? 6 : 9;
    const expectedClues = difficulty === 'easiest' ? 24 : difficulty === 'easy' ? 46 : 30;
    assert.equal(validOfflineBeastdokuBoard(puzzle.givens, size), true);
    assert.equal(validOfflineBeastdokuBoard(puzzle.solution, size), true);
    assertSolvedGrid(puzzle.solution, size);
    assert.equal(puzzle.givens.filter(Boolean).length, expectedClues);
    assert.equal(countOfflineBeastdokuSolutions(puzzle.givens), 1);
    assert.ok(puzzle.givens.every((value, index) => value === 0 || value === puzzle.solution[index]));
    if (difficulty === 'easy') assertNormalBlockMinimum(puzzle.givens);
    const serialized = JSON.stringify(puzzle.givens);
    assert.equal(seen.has(serialized), false);
    seen.add(serialized);
    assert.equal(offlineBeastdokuIsSolved(puzzle.solution, puzzle.solution), true);
  }
  assert.equal(offlineBeastdokuCheckLimit('easiest'), 10);
  assert.equal(offlineBeastdokuCheckLimit('easy'), 10);
  assert.equal(offlineBeastdokuCheckLimit('normal'), 5);
});

test('offline checks preserve entered values and report correct and incorrect cells separately', () => {
  const puzzle = generateOfflineBeastdoku('easiest');
  const board = [...puzzle.givens];
  const empty = board.findIndex((value) => value === 0);
  const wrong = puzzle.solution[empty] === 1 ? 2 : 1;
  board[empty] = wrong;
  const before = [...board];
  const checked = checkOfflineBeastdokuBoard(board, puzzle.solution);
  assert.deepEqual(board, before);
  assert.deepEqual(checked.correct, board
    .map((value, index) => value !== 0 && value === puzzle.solution[index] ? index : -1)
    .filter((index) => index >= 0));
  assert.deepEqual(checked.incorrect, [empty]);
  assert.equal(offlineBeastdokuCandidates(puzzle.givens, empty).includes(puzzle.solution[empty]!), true);
  assert.equal(offlineBeastdokuIsSolved(board, puzzle.solution), false);
});

test('offline solver rejects invalid grid sizes, values, and duplicate clues', () => {
  assert.equal(validOfflineBeastdokuBoard(Array(36).fill(0)), true);
  assert.equal(validOfflineBeastdokuBoard(Array(81).fill(0)), true);
  assert.equal(validOfflineBeastdokuBoard(Array(35).fill(0)), false);
  assert.equal(validOfflineBeastdokuBoard([...Array(36).fill(0).slice(0, 35), 7]), false);
  assert.equal(countOfflineBeastdokuSolutions(Array(35).fill(0)), 0);
  assert.equal(countOfflineBeastdokuSolutions(Array(81).fill(1)), 0);
  assert.throws(() => generateOfflineBeastdoku('normal', () => 10));
});
