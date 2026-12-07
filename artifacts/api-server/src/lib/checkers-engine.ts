import { randomInt } from 'node:crypto';
export type Color = 'r' | 'b';
export type Difficulty = 'easy' | 'normal' | 'hard';
export type Move = { path: number[]; captures: number[] };
export type Position = {
  board: number[]; turn: Color; legal_moves: Move[]; moves: { color: Color; path: number[]; captures: number[] }[];
  outcome: 'playing' | 'win' | 'loss' | 'draw' | 'resigned'; reason: string;
  quiet: number; repetitions: Record<string, number>;
};
const opponent = (c: Color): Color => c === 'r' ? 'b' : 'r';
const owner = (p: number): Color | null => !p ? null : p % 2 ? 'r' : 'b';
const dirs = (p: number) => p >= 3 ? [-1, 1] : p === 1 ? [-1] : [1];
const square = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8 ? r * 8 + c : -1;
const crowned = (p: number, at: number) => p === 1 && at < 8 || p === 2 && at >= 56;
function botSurrenderReason(board: number[], human: Color): string | null {
  let humanPieces = 0, botPieces = 0;
  for (const piece of board) {
    const color = owner(piece);
    if (color === human) humanPieces++;
    else if (color === opponent(human)) botPieces++;
  }
  if (botPieces === 1 && humanPieces >= 2) {
    return 'The bot surrendered with one piece left against two or more of yours.';
  }
  if (botPieces === 2 && humanPieces >= 5) {
    return 'The bot surrendered with two pieces left against your five or more.';
  }
  return null;
}
export function legalMoves(board: number[], color: Color): Move[] {
  const jumps: Move[] = [], steps: Move[] = [];
  function chain(b: number[], at: number, path: number[], captures: number[]) {
    const p = b[at], row = Math.floor(at / 8), col = at % 8; let found = false;
    for (const dr of dirs(p)) for (const dc of [-1, 1]) {
      const mid = square(row + dr, col + dc), to = square(row + 2 * dr, col + 2 * dc);
      if (mid < 0 || to < 0 || !b[mid] || owner(b[mid]) === color || b[to]) continue;
      found = true; const n = b.slice(); n[at] = 0; n[mid] = 0; n[to] = p;
      const next = { path: [...path, to], captures: [...captures, mid] };
      // American checkers: crowning ends this turn, including a capture chain.
      if (crowned(p, to)) jumps.push(next); else chain(n, to, next.path, next.captures);
    }
    if (!found && captures.length) jumps.push({ path, captures });
  }
  board.forEach((p, from) => {
    if (owner(p) !== color) return;
    chain(board, from, [from], []);
    for (const dr of dirs(p)) for (const dc of [-1, 1]) {
      const to = square(Math.floor(from / 8) + dr, from % 8 + dc);
      if (to >= 0 && !board[to]) steps.push({ path: [from, to], captures: [] });
    }
  });
  return jumps.length ? jumps : steps;
}
export function applyCheckersMove(board: number[], move: Move): number[] {
  const n = board.slice(), from = move.path[0], to = move.path.at(-1)!; const p = n[from];
  n[from] = 0;
  const capturedSquares = new Set(move.captures);
  // Derive every jumped square from the full landing path as a safeguard for
  // multi-jumps: each two-square diagonal segment removes its midpoint.
  for (let i = 1; i < move.path.length; i++) {
    const start = move.path[i - 1], end = move.path[i];
    const dr = Math.floor(end / 8) - Math.floor(start / 8), dc = end % 8 - start % 8;
    if (Math.abs(dr) === 2 && Math.abs(dc) === 2) {
      const middleRow = (Math.floor(start / 8) + Math.floor(end / 8)) / 2;
      const middleCol = ((start % 8) + (end % 8)) / 2;
      capturedSquares.add(middleRow * 8 + middleCol);
    }
  }
  for (const captured of capturedSquares) n[captured] = 0;
  n[to] = crowned(p, to) ? p + 2 : p; return n;
}
const key = (board: number[], color: Color) => board.join('') + color;
function evaluate(board: number[], color: Color) {
  return board.reduce((total, p, at) => {
    if (!p) return total; const c = owner(p)!, row = Math.floor(at / 8), col = at % 8;
    const value = (p >= 3 ? 175 : 100 + (c === 'r' ? 7 - row : row) * 3) + (col > 1 && col < 6 ? 4 : 0);
    return total + (c === color ? value : -value);
  }, 0);
}
export function botMove(board: number[], color: Color, difficulty: Difficulty): Move {
  const moves = legalMoves(board, color); if (!moves.length) throw Error('No legal Checkers move');
  if (difficulty === 'easy') return moves[randomInt(moves.length)];
  const deadline = Date.now() + 40; let nodes = 0;
  function search(b: number[], turn: Color, depth: number, alpha: number, beta: number): number {
    if (++nodes > 18000 || Date.now() > deadline) return evaluate(b, color);
    const options = legalMoves(b, turn);
    if (!options.length) return turn === color ? -10000 - depth : 10000 + depth;
    if (!depth) return evaluate(b, color);
    let best = turn === color ? -Infinity : Infinity;
    for (const m of options) {
      const value = search(applyCheckersMove(b, m), opponent(turn), depth - 1, alpha, beta);
      if (turn === color) { best = Math.max(best, value); alpha = Math.max(alpha, best); }
      else { best = Math.min(best, value); beta = Math.min(beta, best); }
      if (beta <= alpha || nodes > 18000 || Date.now() > deadline) break;
    }
    return best;
  }
  let best = -Infinity, choices: Move[] = [];
  // Evaluate every move cheaply first, then refine all candidates with bounded look-ahead.
  for (const m of moves) {
    const value = evaluate(applyCheckersMove(board, m), color);
    if (value > best) { best = value; choices = [m]; } else if (value === best) choices.push(m);
  }
  if (difficulty === 'hard') {
    for (const depth of [2, 4]) {
      let score = -Infinity, refined: Move[] = [], complete = true;
      for (const m of moves) {
        const value = search(applyCheckersMove(board, m), opponent(color), depth - 1, -Infinity, Infinity);
        if (Date.now() > deadline || nodes > 18000) { complete = false; break; }
        if (value > score) { score = value; refined = [m]; } else if (value === score) refined.push(m);
      }
      if (complete && refined.length) choices = refined; else break;
    }
  }
  return choices[randomInt(choices.length)];
}
function play(p: Position, m: Move, human: Color): Position {
  const piece = p.board[m.path[0]], board = applyCheckersMove(p.board, m), turn = opponent(p.turn);
  const quiet = m.captures.length || piece < 3 ? 0 : p.quiet + 1;
  const k = key(board, turn), repetitions = { ...p.repetitions, [k]: (p.repetitions[k] || 0) + 1 };
  const moves = [...p.moves, { color: p.turn, path: m.path, captures: m.captures }];
  const legal = legalMoves(board, turn);
  let outcome: Position['outcome'] = 'playing', reason = '';
  if (!legal.length) { outcome = turn === human ? 'loss' : 'win'; reason = 'No legal moves remain.'; }
  else if (repetitions[k] >= 3) { outcome = 'draw'; reason = 'The same position occurred three times.'; }
  else if (quiet >= 80) { outcome = 'draw'; reason = '40 moves per side without a capture or man moving.'; }
  else if (moves.length >= 600) { outcome = 'draw'; reason = 'The 600-ply game limit was reached.'; }
  return { board, turn, quiet, repetitions, moves, legal_moves: outcome === 'playing' ? legal : [], outcome, reason };
}
export function startCheckers(difficulty: Difficulty, human: Color): Position {
  const board = Array.from({ length: 64 }, (_, at) => {
    const r = Math.floor(at / 8); return (r + at % 8) % 2 ? r < 3 ? 2 : r > 4 ? 1 : 0 : 0;
  });
  let p: Position = { board, turn: 'r', quiet: 0, repetitions: { [key(board, 'r')]: 1 }, moves: [], legal_moves: legalMoves(board, 'r'), outcome: 'playing', reason: '' };
  if (human === 'b') p = play(p, botMove(p.board, 'r', difficulty), human);
  return p;
}
export function advanceCheckers(position: Position, path: number[], difficulty: Difficulty, human: Color): Position {
  if (position.outcome !== 'playing' || position.turn !== human) throw Error('It is not your turn.');
  const legal = legalMoves(position.board, human).find(m => m.path.length === path.length && m.path.every((v, i) => v === path[i]));
  if (!legal) throw Error('That move is not legal. Captures and complete jump chains are mandatory.');
  let p = play(position, legal, human);
  if (p.outcome === 'playing') {
    const surrenderReason = botSurrenderReason(p.board, human);
    if (surrenderReason) p = { ...p, outcome: 'win', reason: surrenderReason, legal_moves: [] };
    else p = play(p, botMove(p.board, p.turn, difficulty), human);
  }
  return p;
}

/** Replays a locally played game from its server-prepared starting position. */
export function completeOfflineCheckers(
  initial: Position,
  transcript: { color: Color; path: number[]; captures: number[] }[],
  difficulty: Difficulty,
  human: Color,
  resigned: boolean,
): Position {
  if (transcript.length < initial.moves.length ||
    initial.moves.some((move, index) => {
      const recorded = transcript[index];
      return !recorded || recorded.color !== move.color ||
        recorded.path.length !== move.path.length || recorded.path.some((square, i) => square !== move.path[i]);
    })) {
    throw new Error('This Checkers history does not match the prepared game.');
  }
  let position = initial;
  for (const recorded of transcript.slice(initial.moves.length)) {
    if (position.outcome !== 'playing') throw new Error('The Checkers history continues after the game ended.');
    if (recorded.color !== position.turn) throw new Error('The Checkers history has an out-of-turn move.');
    const move = legalMoves(position.board, position.turn).find((candidate) =>
      candidate.path.length === recorded.path.length && candidate.path.every((square, i) => square === recorded.path[i]));
    if (!move) throw new Error('The Checkers history contains an illegal move.');
    position = play(position, move, human);
    if (recorded.color === human && position.outcome === 'playing') {
      const surrenderReason = botSurrenderReason(position.board, human);
      if (surrenderReason) position = { ...position, outcome: 'win', reason: surrenderReason, legal_moves: [] };
    }
  }
  if (resigned) return { ...position, outcome: 'resigned', reason: 'You resigned. No rewards are awarded.', legal_moves: [] };
  if (position.outcome === 'playing') throw new Error('Finish or resign the Checkers game before syncing it.');
  return position;
}
