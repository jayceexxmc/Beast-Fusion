export const CONNECT_FOUR_ROWS = 6;
export const CONNECT_FOUR_COLUMNS = 7;
export type ConnectFourDifficulty = 'easy' | 'normal' | 'hard';
export const CONNECT_FOUR_REWARDS = {
  easy: { win: { xp: 50, coins: 25 }, draw: { xp: 25, coins: 12 }, loss: { xp: 25, coins: 5 } },
  normal: { win: { xp: 100, coins: 50 }, draw: { xp: 50, coins: 25 }, loss: { xp: 25, coins: 5 } },
  hard: { win: { xp: 800, coins: 400 }, draw: { xp: 400, coins: 200 }, loss: { xp: 50, coins: 10 } },
} as const;
export type ConnectFourPosition = {
  cells: number[];
  red_seat: number;
  yellow_seat: number;
  last_column: number | null;
  /** Match-specific seed keeps bot variety consistent across online play and offline replay. */
  bot_seed?: number;
  move_history?: { seat: number; piece: 1 | 2; column: number; row: number }[];
};

export function createConnectFour(redSeat: number, yellowSeat: number, botSeed = 0): ConnectFourPosition {
  if (!Number.isInteger(redSeat) || !Number.isInteger(yellowSeat) || redSeat === yellowSeat) {
    throw new Error('Connect Four needs two different seats');
  }
  if (!Number.isInteger(botSeed) || botSeed < 0 || botSeed > 0xffff_ffff) throw new Error('Invalid Connect Four bot seed');
  return { cells: Array(CONNECT_FOUR_ROWS * CONNECT_FOUR_COLUMNS).fill(0), red_seat: redSeat, yellow_seat: yellowSeat, last_column: null, bot_seed: botSeed, move_history: [] };
}

export function pieceForSeat(position: ConnectFourPosition, seat: number): 1 | 2 {
  if (seat === position.red_seat) return 1;
  if (seat === position.yellow_seat) return 2;
  throw new Error('You are not a Connect Four player');
}

export function connectFourColumnIsOpen(position: ConnectFourPosition, column: number): boolean {
  return Number.isInteger(column) && column >= 0 && column < CONNECT_FOUR_COLUMNS
    && position.cells[(CONNECT_FOUR_ROWS - 1) * CONNECT_FOUR_COLUMNS + column] === 0;
}

export function connectFourWouldWin(position: ConnectFourPosition, column: number, piece: 1 | 2): boolean {
  if (!connectFourColumnIsOpen(position, column)) return false;
  const cells = [...position.cells];
  let row = 0;
  while (row < CONNECT_FOUR_ROWS - 1 && cells[row * CONNECT_FOUR_COLUMNS + column] !== 0) row++;
  cells[row * CONNECT_FOUR_COLUMNS + column] = piece;
  return hasConnectFour(cells, row, column, piece);
}

export function dropConnectFourPiece(position: ConnectFourPosition, column: number, seat: number): { position: ConnectFourPosition; won: boolean; draw: boolean } {
  if (!connectFourColumnIsOpen(position, column)) throw new Error('Choose a column that still has room');
  const piece = pieceForSeat(position, seat);
  const cells = [...position.cells];
  let row = 0;
  while (row < CONNECT_FOUR_ROWS - 1 && cells[row * CONNECT_FOUR_COLUMNS + column] !== 0) row++;
  cells[row * CONNECT_FOUR_COLUMNS + column] = piece;
  const next = {
    ...position, cells, last_column: column,
    move_history: [...(position.move_history ?? []), { seat, piece, column, row }],
  };
  return { position: next, won: hasConnectFour(cells, row, column, piece), draw: cells.every((cell) => cell !== 0) };
}

function hasConnectFour(cells: number[], row: number, column: number, piece: number): boolean {
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let count = 1;
    for (const sign of [-1, 1]) {
      let r = row + dr * sign, c = column + dc * sign;
      while (r >= 0 && r < CONNECT_FOUR_ROWS && c >= 0 && c < CONNECT_FOUR_COLUMNS
        && cells[r * CONNECT_FOUR_COLUMNS + c] === piece) {
        count++; r += dr * sign; c += dc * sign;
      }
    }
    if (count >= 4) return true;
  }
  return false;
}

const CENTER_FIRST = [3, 2, 4, 1, 5, 0, 6] as const;
const WINDOWS: number[][] = [];
for (let row = 0; row < CONNECT_FOUR_ROWS; row++) for (let column = 0; column < CONNECT_FOUR_COLUMNS; column++) {
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const endRow = row + dr * 3, endColumn = column + dc * 3;
    if (endRow < 0 || endRow >= CONNECT_FOUR_ROWS || endColumn < 0 || endColumn >= CONNECT_FOUR_COLUMNS) continue;
    WINDOWS.push(Array.from({ length: 4 }, (_, offset) => (row + dr * offset) * CONNECT_FOUR_COLUMNS + column + dc * offset));
  }
}

function orderedOpenColumns(position: ConnectFourPosition) {
  return CENTER_FIRST.filter((column) => connectFourColumnIsOpen(position, column));
}

function botRoll(position: ConnectFourPosition, botSeat: number, salt = 0): number {
  let hash = (position.bot_seed ?? 2_166_136_261) ^ salt;
  for (let index = 0; index < position.cells.length; index++) {
    hash ^= position.cells[index]! + index + 1;
    hash = Math.imul(hash, 16_777_619);
  }
  hash ^= botSeat;
  return Math.imul(hash, 16_777_619) >>> 0;
}

function chooseEasyColumn(position: ConnectFourPosition, botSeat: number, available: readonly number[]) {
  return available[botRoll(position, botSeat) % available.length]!;
}

function evaluatePosition(position: ConnectFourPosition, botPiece: 1 | 2): number {
  const opponentPiece: 1 | 2 = botPiece === 1 ? 2 : 1;
  let score = 0;
  for (let row = 0; row < CONNECT_FOUR_ROWS; row++) {
    const centerPiece = position.cells[row * CONNECT_FOUR_COLUMNS + 3];
    if (centerPiece === botPiece) score += 6;
    else if (centerPiece === opponentPiece) score -= 6;
  }
  for (const window of WINDOWS) {
    let botCount = 0, opponentCount = 0;
    for (const index of window) {
      if (position.cells[index] === botPiece) botCount++;
      else if (position.cells[index] === opponentPiece) opponentCount++;
    }
    if (botCount && opponentCount) continue;
    if (botCount === 3) score += 90;
    else if (botCount === 2) score += 12;
    else if (botCount === 1) score += 1;
    if (opponentCount === 3) score -= 105;
    else if (opponentCount === 2) score -= 14;
    else if (opponentCount === 1) score -= 1;
  }
  return score;
}

const CONNECT_FOUR_WIN_SCORE = 1_000_000;
/** Four plies is 20% less lookahead than the previous five-ply Hard search. */
const HARD_SEARCH_DEPTH = 4;
function minimax(
  position: ConnectFourPosition,
  depth: number,
  maximizing: boolean,
  botPiece: 1 | 2,
  alpha: number,
  beta: number,
): number {
  const available = orderedOpenColumns(position);
  if (depth === 0 || available.length === 0) return evaluatePosition(position, botPiece);
  const opponentPiece: 1 | 2 = botPiece === 1 ? 2 : 1;
  const piece = maximizing ? botPiece : opponentPiece;
  const seat = piece === 1 ? position.red_seat : position.yellow_seat;
  let best = maximizing ? -Infinity : Infinity;
  for (const column of available) {
    const dropped = dropConnectFourPiece(position, column, seat);
    let score: number;
    if (dropped.won) score = maximizing ? CONNECT_FOUR_WIN_SCORE + depth : -CONNECT_FOUR_WIN_SCORE - depth;
    else if (dropped.draw) score = 0;
    else score = minimax(dropped.position, depth - 1, !maximizing, botPiece, alpha, beta);
    if (maximizing) {
      best = Math.max(best, score);
      alpha = Math.max(alpha, best);
    } else {
      best = Math.min(best, score);
      beta = Math.min(beta, best);
    }
    if (beta <= alpha) break;
  }
  return best;
}

function chooseNormalColumn(position: ConnectFourPosition, botSeat: number, botPiece: 1 | 2, available: readonly number[]) {
  // Normal bots occasionally make an unexpected legal move instead of always
  // following the same center-first line. The match seed makes that choice
  // reproducible when an offline game is synced and checked by the server.
  if (botRoll(position, botSeat, 17) % 100 < 28) {
    return available[botRoll(position, botSeat, 29) % available.length]!;
  }
  const scored = available.map((column) => {
    const dropped = dropConnectFourPiece(position, column, botSeat);
    return { column, score: evaluatePosition(dropped.position, botPiece) };
  });
  const bestScore = Math.max(...scored.map((candidate) => candidate.score));
  const variedBest = scored.filter((candidate) => candidate.score >= bestScore - 8);
  return variedBest[botRoll(position, botSeat, 43) % variedBest.length]!.column;
}

/** Prefer an immediate win, then block one, then take a center-weighted legal move. */
export function chooseConnectFourBotColumn(
  position: ConnectFourPosition,
  botSeat: number,
  difficulty: ConnectFourDifficulty = 'normal',
): number {
  const botPiece = pieceForSeat(position, botSeat);
  const opponentPiece: 1 | 2 = botPiece === 1 ? 2 : 1;
  const available = orderedOpenColumns(position);
  if (!available.length) throw new Error('The Connect Four board is full');
  if (difficulty === 'easy') return chooseEasyColumn(position, botSeat, available);
  const win = available.find((column) => connectFourWouldWin(position, column, botPiece));
  if (win !== undefined) return win;
  if (difficulty === 'hard') {
    const scored = available.map((column) => {
      const dropped = dropConnectFourPiece(position, column, botSeat);
      const score = dropped.won ? CONNECT_FOUR_WIN_SCORE
        : dropped.draw ? 0
          : minimax(dropped.position, HARD_SEARCH_DEPTH, false, botPiece, -Infinity, Infinity);
      return { column, score };
    });
    const bestScore = Math.max(...scored.map((candidate) => candidate.score));
    const bestColumns = scored.filter((candidate) => candidate.score === bestScore);
    // Hard keeps its tactical search, but equally strong choices no longer
    // always resolve to the same column.
    return bestColumns[botRoll(position, botSeat, 59) % bestColumns.length]!.column;
  }
  const block = available.find((column) => connectFourWouldWin(position, column, opponentPiece));
  return block ?? chooseNormalColumn(position, botSeat, botPiece, available);
}
