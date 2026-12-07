import { randomInt } from 'node:crypto';

export type SudokuDifficulty = 'easiest' | 'easy' | 'normal';
type GridSize = 6 | 9;
function gridSize(board: number[]): GridSize | null {
  return board.length === 36 ? 6 : board.length === 81 ? 9 : null;
}
function boxShape(size: GridSize) {
  return size === 6 ? { rows: 2, cols: 3 } : { rows: 3, cols: 3 };
}
const shuffled = <T>(items: T[]): T[] => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1); [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
};
export function candidates(board: number[], at: number, requestedSize?: GridSize): number[] {
  const size = requestedSize ?? gridSize(board);
  if (!size || at < 0 || at >= size * size) return [];
  const { rows: boxRows, cols: boxCols } = boxShape(size);
  const row = Math.floor(at / size), col = at % size;
  const used = new Set<number>();
  for (let n = 0; n < size; n++) {
    used.add(board[row * size + n]!);
    used.add(board[n * size + col]!);
    const boxRow = Math.floor(row / boxRows) * boxRows + Math.floor(n / boxCols);
    const boxCol = Math.floor(col / boxCols) * boxCols + n % boxCols;
    used.add(board[boxRow * size + boxCol]!);
  }
  return Array.from({ length: size }, (_, index) => index + 1).filter(n => !used.has(n));
}
export function validBoard(board: unknown): board is number[] {
  if (!Array.isArray(board)) return false;
  const size = gridSize(board);
  return !!size && board.every(n => Number.isInteger(n) && n >= 0 && n <= size);
}
export function countSolutions(input: number[], limit = 2): number {
  if (!validBoard(input)) return 0;
  const size = gridSize(input)!;
  const board = [...input];
  // Reject duplicates among the initial clues too.
  for (let i = 0; i < size * size; i++) if (board[i]) {
    const value = board[i]!; board[i] = 0;
    const legal = candidates(board, i, size).includes(value); board[i] = value;
    if (!legal) return 0;
  }
  const search = (): number => {
    let at = -1, choices: number[] = [];
    for (let i = 0; i < size * size; i++) if (board[i] === 0) {
      const next = candidates(board, i, size);
      if (!next.length) return 0;
      if (at === -1 || next.length < choices.length) { at = i; choices = next; }
      if (next.length === 1) break;
    }
    if (at === -1) return 1;
    let count = 0;
    for (const value of choices) {
      board[at] = value; count += search();
      if (count >= limit) break;
    }
    board[at] = 0; return Math.min(count, limit);
  };
  return search();
}
export function solvedBySingles(input: number[]): boolean {
  if (!validBoard(input)) return false;
  const size = gridSize(input)!;
  const board = [...input];
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < size * size; i++) if (board[i] === 0) {
      const next = candidates(board, i, size);
      if (!next.length) return false;
      if (next.length === 1) { board[i] = next[0]!; changed = true; }
    }
  }
  return !board.includes(0);
}
export function generateSudoku(difficulty: SudokuDifficulty): { givens: number[]; solution: number[] } {
  if (difficulty !== 'easiest' && difficulty !== 'easy' && difficulty !== 'normal') throw Error('Invalid Sudoku difficulty');
  const size: GridSize = difficulty === 'easiest' ? 6 : 9;
  const { rows: boxRows, cols: boxCols } = boxShape(size);
  const total = size * size;
  const target = difficulty === 'easiest' ? 24 : difficulty === 'easy' ? 46 : 30;
  for (let attempt = 0; attempt < 12; attempt++) {
    const groups = (groupSize: number) => shuffled(Array.from({ length: size / groupSize }, (_, group) => group))
      .flatMap(group => shuffled(Array.from({ length: groupSize }, (_, n) => group * groupSize + n)));
    const rows = groups(boxRows), cols = groups(boxCols), digits = shuffled(Array.from({ length: size }, (_, i) => i + 1));
    const solution = rows.flatMap(row => cols.map(col => digits[((row % boxRows) * boxCols + Math.floor(row / boxRows) + col) % size]!));
    const givens = [...solution]; let clues = total;
    for (const at of shuffled(Array.from({ length: total }, (_, n) => n))) {
      const row = Math.floor(at / size), col = at % size;
      const boxStart = Math.floor(row / boxRows) * boxRows * size + Math.floor(col / boxCols) * boxCols;
      let boxClues = 0;
      for (let boxRow = 0; boxRow < boxRows; boxRow++) {
        for (let boxCol = 0; boxCol < boxCols; boxCol++) {
          if (givens[boxStart + boxRow * size + boxCol]) boxClues++;
        }
      }
      // Public Normal uses the internal easy tier and keeps at least four
      // opening clues in every 3×3 block. Public Hard uses this normal tier
      // and starts with only 30 clues.
      if (difficulty === 'easy' && boxClues <= 4) continue;
      const before = givens[at]!; givens[at] = 0;
      if (countSolutions(givens) !== 1 || ((difficulty === 'easiest' || difficulty === 'easy') && !solvedBySingles(givens))) givens[at] = before;
      else clues--;
      if (clues === target) return { givens, solution };
    }
  }
  throw Error('Could not generate a unique puzzle. Please retry.');
}
