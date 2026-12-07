import assert from 'node:assert/strict';
import { countSolutions, generateSudoku, solvedBySingles, validBoard } from './beastdoku-engine';

function assertSolvedGrid(board: number[], size: 6 | 9) {
  const boxRows = size === 6 ? 2 : 3;
  const boxCols = size / boxRows;
  const expected = Array.from({ length: size }, (_, index) => index + 1);
  const check = (cells: number[]) => assert.deepEqual([...new Set(cells)].sort((a, b) => a - b), expected);
  for (let i = 0; i < size; i++) {
    check(Array.from({ length: size }, (_, c) => board[i * size + c]!));
    check(Array.from({ length: size }, (_, r) => board[r * size + i]!));
  }
  for (let r = 0; r < size; r += boxRows) for (let c = 0; c < size; c += boxCols) {
    check(Array.from({ length: size }, (_, k) => board[(r + Math.floor(k / boxCols)) * size + c + k % boxCols]!));
  }
}

function assertNormalBlockMinimum(board: number[]) {
  for (let r = 0; r < 9; r += 3) for (let c = 0; c < 9; c += 3) {
    let clues = 0;
    for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) {
      if (board[(r + dr) * 9 + c + dc]) clues++;
    }
    assert(clues >= 4, `Normal block at ${r},${c} has only ${clues} clues`);
  }
}

const seen = new Set<string>();
const started = Date.now();
for (const difficulty of ['easiest', 'easy', 'normal'] as const) {
  for (let n = 0; n < 40; n++) {
    const {givens,solution} = generateSudoku(difficulty);
    assert(validBoard(givens)); assert(validBoard(solution));
    assertSolvedGrid(solution, difficulty === 'easiest' ? 6 : 9);
    assert.equal(givens.filter(Boolean).length, difficulty === 'easiest' ? 24 : difficulty === 'easy' ? 46 : 30);
    if (difficulty === 'easy') assertNormalBlockMinimum(givens);
    assert(givens.every((value,i) => value === 0 || value === solution[i]));
    const original = JSON.stringify(givens);
    assert.equal(countSolutions(givens), 1);
    assert.equal(JSON.stringify(givens), original);
    assert.equal(countSolutions(solution), 1);
    if (difficulty !== 'normal') assert(solvedBySingles(givens));
    assert(!seen.has(original)); seen.add(original);
    const broken = [...solution]; broken[0] = broken[1]!;
    assert.equal(countSolutions(broken), 0);
  }
}
assert.equal(countSolutions(Array(81).fill(0)), 2);
assert.equal(countSolutions(Array(36).fill(0)), 2);
for (const invalid of [[],Array(35).fill(0),Array(80).fill(0),Array(36).fill(7),Array(81).fill(10),Array(81).fill(null),Array(81).fill(1.5),Array(81).fill('1')]) assert(!validBoard(invalid));
assert.throws(() => generateSudoku('hard' as 'easy'));
console.log(`PASS Beastdoku engine: 120 distinct, uniquely solvable puzzles; Easiest 6×6 (24 clues), Normal 9×9 (46 singles-solvable clues, 4+ clues per block), Hard 9×9 (30 clues); invalid grids, duplicate digits, solution counting, input immutability. ${Date.now()-started}ms.`);
