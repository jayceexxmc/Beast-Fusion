export type OfflineBeastdokuDifficulty = 'easiest' | 'easy' | 'normal';
export type OfflineBeastdokuGridSize = 6 | 9;
export type GeneratedOfflineBeastdokuPuzzle = {
  givens: number[];
  solution: number[];
};

function gridSize(board: unknown): OfflineBeastdokuGridSize | null {
  if (!Array.isArray(board)) return null;
  return board.length === 36 ? 6 : board.length === 81 ? 9 : null;
}

function boxShape(size: OfflineBeastdokuGridSize) {
  return size === 6 ? { rows: 2, cols: 3 } : { rows: 3, cols: 3 };
}

function secureRandomInt(maxExclusive: number): number {
  if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1) {
    throw new Error('The puzzle generator received an invalid random range.');
  }
  if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
    throw new Error('Secure random numbers are unavailable on this device.');
  }
  const range = 0x1_0000_0000;
  const limit = Math.floor(range / maxExclusive) * maxExclusive;
  const value = new Uint32Array(1);
  do {
    crypto.getRandomValues(value);
  } while (value[0]! >= limit);
  return value[0]! % maxExclusive;
}

function shuffled<T>(items: T[], randomInt: (maxExclusive: number) => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const next = randomInt(index + 1);
    if (!Number.isSafeInteger(next) || next < 0 || next > index) {
      throw new Error('The puzzle generator received an invalid random result.');
    }
    [result[index], result[next]] = [result[next]!, result[index]!];
  }
  return result;
}

export function validOfflineBeastdokuBoard(
  board: unknown,
  expectedSize?: OfflineBeastdokuGridSize,
): board is number[] {
  const size = gridSize(board);
  return !!size && (!expectedSize || size === expectedSize)
    && (board as unknown[]).every((value) => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= size);
}

export function offlineBeastdokuCandidates(board: number[], at: number): number[] {
  const size = gridSize(board);
  if (!size || !validOfflineBeastdokuBoard(board) || !Number.isInteger(at) || at < 0 || at >= size * size) {
    return [];
  }
  const { rows: boxRows, cols: boxCols } = boxShape(size);
  const row = Math.floor(at / size);
  const col = at % size;
  const used = new Set<number>();
  for (let offset = 0; offset < size; offset += 1) {
    used.add(board[row * size + offset]!);
    used.add(board[offset * size + col]!);
    const boxRow = Math.floor(row / boxRows) * boxRows + Math.floor(offset / boxCols);
    const boxCol = Math.floor(col / boxCols) * boxCols + offset % boxCols;
    used.add(board[boxRow * size + boxCol]!);
  }
  return Array.from({ length: size }, (_, index) => index + 1).filter((value) => !used.has(value));
}

export function countOfflineBeastdokuSolutions(input: number[], limit = 2): number {
  if (!validOfflineBeastdokuBoard(input) || !Number.isSafeInteger(limit) || limit < 1) return 0;
  const size = gridSize(input)!;
  const board = [...input];
  for (let index = 0; index < board.length; index += 1) {
    const value = board[index]!;
    if (!value) continue;
    board[index] = 0;
    const legal = offlineBeastdokuCandidates(board, index).includes(value);
    board[index] = value;
    if (!legal) return 0;
  }

  const search = (): number => {
    let selected = -1;
    let options: number[] = [];
    for (let index = 0; index < board.length; index += 1) {
      if (board[index] !== 0) continue;
      const candidates = offlineBeastdokuCandidates(board, index);
      if (candidates.length === 0) return 0;
      if (selected === -1 || candidates.length < options.length) {
        selected = index;
        options = candidates;
      }
      if (candidates.length === 1) break;
    }
    if (selected === -1) return 1;
    let count = 0;
    for (const value of options) {
      board[selected] = value;
      count += search();
      if (count >= limit) break;
    }
    board[selected] = 0;
    return Math.min(count, limit);
  };
  return search();
}

function solvedBySingles(input: number[]): boolean {
  if (!validOfflineBeastdokuBoard(input)) return false;
  const board = [...input];
  let changed = true;
  while (changed) {
    changed = false;
    for (let index = 0; index < board.length; index += 1) {
      if (board[index] !== 0) continue;
      const candidates = offlineBeastdokuCandidates(board, index);
      if (candidates.length === 0) return false;
      if (candidates.length === 1) {
        board[index] = candidates[0]!;
        changed = true;
      }
    }
  }
  return !board.includes(0);
}

export function generateOfflineBeastdoku(
  difficulty: OfflineBeastdokuDifficulty,
  randomInt = secureRandomInt,
): GeneratedOfflineBeastdokuPuzzle {
  if (!['easiest', 'easy', 'normal'].includes(difficulty)) {
    throw new Error('Choose a valid Beastdoku difficulty.');
  }
  const size: OfflineBeastdokuGridSize = difficulty === 'easiest' ? 6 : 9;
  const { rows: boxRows, cols: boxCols } = boxShape(size);
  const total = size * size;
  const targetClues = difficulty === 'easiest' ? 24 : difficulty === 'easy' ? 46 : 30;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const groups = (groupSize: number) => shuffled(
      Array.from({ length: size / groupSize }, (_, group) => group),
      randomInt,
    ).flatMap((group) => shuffled(
      Array.from({ length: groupSize }, (_, index) => group * groupSize + index),
      randomInt,
    ));
    const rows = groups(boxRows);
    const columns = groups(boxCols);
    const digits = shuffled(Array.from({ length: size }, (_, index) => index + 1), randomInt);
    const solution = rows.flatMap((row) => columns.map((column) =>
      digits[((row % boxRows) * boxCols + Math.floor(row / boxRows) + column) % size]!));
    const givens = [...solution];
    let clues = total;
    for (const cell of shuffled(Array.from({ length: total }, (_, index) => index), randomInt)) {
      const row = Math.floor(cell / size);
      const column = cell % size;
      const boxStart = Math.floor(row / boxRows) * boxRows * size
        + Math.floor(column / boxCols) * boxCols;
      let cluesInBox = 0;
      for (let boxRow = 0; boxRow < boxRows; boxRow += 1) {
        for (let boxColumn = 0; boxColumn < boxCols; boxColumn += 1) {
          if (givens[boxStart + boxRow * size + boxColumn]) cluesInBox += 1;
        }
      }
      if (difficulty === 'easy' && cluesInBox <= 4) continue;
      const previous = givens[cell]!;
      givens[cell] = 0;
      const mustSolveBySingles = difficulty !== 'normal';
      if (countOfflineBeastdokuSolutions(givens) !== 1
        || (mustSolveBySingles && !solvedBySingles(givens))) {
        givens[cell] = previous;
      } else {
        clues -= 1;
      }
      if (clues === targetClues) return { givens, solution };
    }
  }
  throw new Error('Could not generate a unique puzzle. Try again.');
}

export function offlineBeastdokuIsSolved(board: number[], solution: number[]): boolean {
  return validOfflineBeastdokuBoard(board)
    && validOfflineBeastdokuBoard(solution, gridSize(board) ?? undefined)
    && !board.includes(0)
    && board.every((value, index) => value === solution[index])
    && countOfflineBeastdokuSolutions(board) === 1;
}

export function offlineBeastdokuCheckLimit(difficulty: OfflineBeastdokuDifficulty): number {
  return difficulty === 'normal' ? 5 : 10;
}

export function checkOfflineBeastdokuBoard(
  board: number[],
  solution: number[],
): { correct: number[]; incorrect: number[] } {
  if (!validOfflineBeastdokuBoard(board) || !validOfflineBeastdokuBoard(solution, gridSize(board) ?? undefined)) {
    throw new Error('The saved Beastdoku board is invalid.');
  }
  const correct: number[] = [];
  const incorrect: number[] = [];
  board.forEach((value, index) => {
    if (!value) return;
    (value === solution[index] ? correct : incorrect).push(index);
  });
  return { correct, incorrect };
}
