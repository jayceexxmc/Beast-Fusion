import type { CheckersColor, CheckersDifficulty, CheckersMove, CheckersPosition } from './checkers-db';

const opponent = (color: CheckersColor): CheckersColor => color === 'r' ? 'b' : 'r';
const owner = (piece: number): CheckersColor | null => !piece ? null : piece % 2 ? 'r' : 'b';
const directions = (piece: number) => piece >= 3 ? [-1, 1] : piece === 1 ? [-1] : [1];
const squareAt = (row: number, col: number) => row >= 0 && row < 8 && col >= 0 && col < 8 ? row * 8 + col : -1;
const isCrowned = (piece: number, at: number) => piece === 1 && at < 8 || piece === 2 && at >= 56;

function randomInt(max: number): number {
  if (!globalThis.crypto?.getRandomValues) return Math.floor(Math.random() * max);
  const bound = Math.floor(0x1_0000_0000 / max) * max;
  const value = new Uint32Array(1);
  do { crypto.getRandomValues(value); } while (value[0]! >= bound);
  return value[0]! % max;
}

function legalMoves(board: number[], color: CheckersColor): CheckersMove[] {
  const jumps: CheckersMove[] = [], steps: CheckersMove[] = [];
  function chain(current: number[], at: number, path: number[], captures: number[]) {
    const piece = current[at]!, row = Math.floor(at / 8), col = at % 8;
    let found = false;
    for (const dr of directions(piece)) for (const dc of [-1, 1]) {
      const middle = squareAt(row + dr, col + dc), landing = squareAt(row + 2 * dr, col + 2 * dc);
      if (middle < 0 || landing < 0 || !current[middle] || owner(current[middle]!) === color || current[landing]) continue;
      found = true;
      const nextBoard = current.slice(); nextBoard[at] = 0; nextBoard[middle] = 0; nextBoard[landing] = piece;
      const nextPath = [...path, landing], nextCaptures = [...captures, middle];
      if (isCrowned(piece, landing)) jumps.push({ path: nextPath, captures: nextCaptures });
      else chain(nextBoard, landing, nextPath, nextCaptures);
    }
    if (!found && captures.length) jumps.push({ path, captures });
  }
  board.forEach((piece, from) => {
    if (owner(piece) !== color) return;
    chain(board, from, [from], []);
    for (const dr of directions(piece)) for (const dc of [-1, 1]) {
      const to = squareAt(Math.floor(from / 8) + dr, from % 8 + dc);
      if (to >= 0 && !board[to]) steps.push({ path: [from, to], captures: [] });
    }
  });
  return jumps.length ? jumps : steps;
}

export function applyOfflineCheckersMove(board: number[], move: CheckersMove): number[] {
  const next = board.slice(), from = move.path[0]!, to = move.path.at(-1)!, piece = next[from]!;
  next[from] = 0;
  const captured = new Set(move.captures);
  for (let i = 1; i < move.path.length; i += 1) {
    const start = move.path[i - 1]!, end = move.path[i]!;
    const dr = Math.floor(end / 8) - Math.floor(start / 8), dc = end % 8 - start % 8;
    if (Math.abs(dr) === 2 && Math.abs(dc) === 2) {
      captured.add(((Math.floor(start / 8) + Math.floor(end / 8)) / 2) * 8 + (start % 8 + end % 8) / 2);
    }
  }
  for (const at of captured) next[at] = 0;
  next[to] = isCrowned(piece, to) ? piece + 2 : piece;
  return next;
}

function key(board: number[], color: CheckersColor) { return board.join('') + color; }
function evaluate(board: number[], perspective: CheckersColor) {
  return board.reduce((total, piece, at) => {
    if (!piece) return total;
    const color = owner(piece)!, row = Math.floor(at / 8), col = at % 8;
    const value = (piece >= 3 ? 175 : 100 + (color === 'r' ? 7 - row : row) * 3) + (col > 1 && col < 6 ? 4 : 0);
    return total + (color === perspective ? value : -value);
  }, 0);
}

function botMove(board: number[], color: CheckersColor, difficulty: CheckersDifficulty): CheckersMove {
  const moves = legalMoves(board, color);
  if (!moves.length) throw new Error('No legal Checkers move');
  if (difficulty === 'easy') return moves[randomInt(moves.length)]!;
  const deadline = Date.now() + 40;
  let nodes = 0;
  function search(current: number[], turn: CheckersColor, depth: number, alpha: number, beta: number): number {
    if (++nodes > 18000 || Date.now() > deadline) return evaluate(current, color);
    const options = legalMoves(current, turn);
    if (!options.length) return turn === color ? -10000 - depth : 10000 + depth;
    if (!depth) return evaluate(current, color);
    let best = turn === color ? -Infinity : Infinity;
    for (const move of options) {
      const value = search(applyOfflineCheckersMove(current, move), opponent(turn), depth - 1, alpha, beta);
      if (turn === color) { best = Math.max(best, value); alpha = Math.max(alpha, best); }
      else { best = Math.min(best, value); beta = Math.min(beta, best); }
      if (beta <= alpha || nodes > 18000 || Date.now() > deadline) break;
    }
    return best;
  }
  let best = -Infinity, choices: CheckersMove[] = [];
  for (const move of moves) {
    const score = evaluate(applyOfflineCheckersMove(board, move), color);
    if (score > best) { best = score; choices = [move]; }
    else if (score === best) choices.push(move);
  }
  if (difficulty === 'hard') {
    for (const depth of [2, 4]) {
      let scoreBest = -Infinity, refined: CheckersMove[] = [], complete = true;
      for (const move of moves) {
        const score = search(applyOfflineCheckersMove(board, move), opponent(color), depth - 1, -Infinity, Infinity);
        if (Date.now() > deadline || nodes > 18000) { complete = false; break; }
        if (score > scoreBest) { scoreBest = score; refined = [move]; }
        else if (score === scoreBest) refined.push(move);
      }
      if (complete && refined.length) choices = refined;
      else break;
    }
  }
  return choices[randomInt(choices.length)]!;
}

function play(position: CheckersPosition, move: CheckersMove, human: CheckersColor): CheckersPosition {
  const piece = position.board[move.path[0]!]!, board = applyOfflineCheckersMove(position.board, move), turn = opponent(position.turn);
  const quiet = move.captures.length || piece < 3 ? 0 : position.quiet + 1;
  const repetitionKey = key(board, turn);
  const repetitions = { ...position.repetitions, [repetitionKey]: (position.repetitions[repetitionKey] || 0) + 1 };
  const moves = [...position.moves, { color: position.turn, path: move.path, captures: move.captures }];
  const legal = legalMoves(board, turn);
  let outcome: CheckersPosition['outcome'] = 'playing', reason = '';
  if (!legal.length) { outcome = turn === human ? 'loss' : 'win'; reason = 'No legal moves remain.'; }
  else if (repetitions[repetitionKey]! >= 3) { outcome = 'draw'; reason = 'The same position occurred three times.'; }
  else if (quiet >= 80) { outcome = 'draw'; reason = '40 moves per side without a capture or man moving.'; }
  else if (moves.length >= 600) { outcome = 'draw'; reason = 'The 600-ply game limit was reached.'; }
  return { board, turn, quiet, repetitions, moves, legal_moves: outcome === 'playing' ? legal : [], outcome, reason };
}

function surrenderReason(board: number[], human: CheckersColor): string | null {
  let humanPieces = 0, botPieces = 0;
  for (const piece of board) {
    const color = owner(piece);
    if (color === human) humanPieces += 1;
    else if (color === opponent(human)) botPieces += 1;
  }
  if (botPieces === 1 && humanPieces >= 2) return 'The bot surrendered with one piece left against two or more of yours.';
  if (botPieces === 2 && humanPieces >= 5) return 'The bot surrendered with two pieces left against your five or more.';
  return null;
}

export function createOfflineCheckersPosition(): CheckersPosition {
  const board = Array.from({ length: 64 }, (_, at) => {
    const row = Math.floor(at / 8);
    return (row + at % 8) % 2 ? row < 3 ? 2 : row > 4 ? 1 : 0 : 0;
  });
  return {
    board,
    turn: 'r',
    quiet: 0,
    repetitions: { [key(board, 'r')]: 1 },
    moves: [],
    legal_moves: legalMoves(board, 'r'),
    outcome: 'playing',
    reason: '',
  };
}

export function advanceOfflineCheckers(
  position: CheckersPosition,
  path: number[],
  difficulty: CheckersDifficulty,
  human: CheckersColor,
): CheckersPosition {
  if (position.outcome !== 'playing' || position.turn !== human) throw new Error('It is not your turn.');
  const move = legalMoves(position.board, human).find((candidate) =>
    candidate.path.length === path.length && candidate.path.every((square, index) => square === path[index]));
  if (!move) throw new Error('That move is not legal. Captures and complete jump chains are mandatory.');
  let next = play(position, move, human);
  if (next.outcome === 'playing') {
    const surrender = surrenderReason(next.board, human);
    if (surrender) next = { ...next, outcome: 'win', reason: surrender, legal_moves: [] };
    else next = play(next, botMove(next.board, next.turn, difficulty), human);
  }
  return next;
}
