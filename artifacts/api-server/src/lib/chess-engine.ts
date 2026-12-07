import { Chess, type Move, type Square } from 'chess.js';
import { randomInt } from 'node:crypto';
import { CHESS_HARD_BOT_SEARCH } from '@workspace/game-engines';
export type Difficulty = 'easy' | 'normal' | 'hard';
export type Color = 'w' | 'b';
export type MoveInput = { from: string; to: string; promotion?: string };
export type Outcome = 'playing' | 'win' | 'loss' | 'draw' | 'resigned';
export type Position = {
  fen: string; moves: string[]; turn: Color; check: boolean;
  legal_moves: MoveInput[]; outcome: Outcome; reason: string;
  last_move: (MoveInput & { san: string }) | null;
  captures?: { by: Color; piece: 'p' | 'n' | 'b' | 'r' | 'q' }[];
};
type Capture = NonNullable<Position['captures']>[number];

function capturedPieces(history: Move[]): Capture[] {
  return history.flatMap((move) => move.captured
    ? [{ by: move.color, piece: move.captured as Capture['piece'] }]
    : []);
}

/** Backfill capture summaries for games saved before the summary field existed. */
export function addChessCaptures(position: Position): Position {
  if (Array.isArray(position.captures)) return position;
  const c = new Chess();
  for (const san of position.moves) c.move(san);
  if (c.fen() !== position.fen) throw new Error('Saved Chess position is inconsistent');
  return { ...position, captures: capturedPieces(c.history({ verbose: true })) };
}
const VALUE = { p: 100, n: 320, b: 335, r: 500, q: 900, k: 0 };
const input = (m: Move): MoveInput => ({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
function evaluate(c: Chess): number {
  let score = 0; const board = c.board();
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const p = board[row]?.[col]; if (!p) continue;
    const rank = p.color === 'w' ? 7 - row : row;
    const center = 7 - (Math.abs(col - 3.5) + Math.abs(row - 3.5));
    const bonus = p.type === 'p' ? rank * 8 + center * 2 : p.type === 'n' || p.type === 'b' ? center * 10 : p.type === 'k' ? -center * 5 : center * 2;
    score += (p.color === 'w' ? 1 : -1) * (VALUE[p.type] + bonus);
  }
  return score * (c.turn() === 'w' ? 1 : -1);
}

/** The bot resigns only when material and piece-count evidence make recovery unlikely. */
export function botWouldForfeit(c: Chess, humanColor: Color): boolean {
  const botColor: Color = humanColor === 'w' ? 'b' : 'w';
  if (c.turn() !== botColor || c.isCheckmate() || c.isStalemate() || c.isDraw()) return false;
  const pieces = c.board().flat().filter((p): p is NonNullable<typeof p> => p !== null);
  const botPieces = pieces.filter((p) => p.color === botColor);
  const humanPieces = pieces.filter((p) => p.color === humanColor);
  const material = (color: Color) => pieces.filter((p) => p.color === color)
    .reduce((sum, piece) => sum + VALUE[piece.type], 0);
  const gap = material(humanColor) - material(botColor);
  const losingEndgame = botPieces.length <= 2 && humanPieces.length > botPieces.length && gap >= 200;
  const overwhelminglyLost = gap >= 500 && evaluate(c) <= -1400;
  return losingEndgame || overwhelminglyLost;
}
function ordered(c: Chess): Move[] {
  return c.moves({ verbose: true }).sort((a, b) => {
    const priority = (m: Move) => (m.san.endsWith('#') ? 100000 : 0) +
      (m.captured ? 10 * VALUE[m.captured] - VALUE[m.piece] : 0) +
      (m.promotion ? VALUE[m.promotion] : 0) + (m.san.includes('+') ? 40 : 0);
    return priority(b) - priority(a);
  });
}
export function chooseBot(c: Chess, difficulty: Difficulty): MoveInput {
  if (difficulty === 'easy') {
    const legal = c.moves({ verbose: true });
    if (!legal.length) throw new Error('No legal bot moves');
    return input(legal[randomInt(legal.length)]!);
  }
  const root = ordered(c); if (!root.length) throw new Error('No legal bot moves');
  const hard = difficulty === 'hard';
  const deadline = Date.now() + (hard ? CHESS_HARD_BOT_SEARCH.timeMs : 150);
  const maxNodes = hard ? CHESS_HARD_BOT_SEARCH.maxNodes : 2500;
  let nodes = 0, stopped = false, best = root[0]!;
  function search(depth: number, alpha: number, beta: number, ply: number, extension = 0): number {
    if (++nodes > maxNodes || Date.now() >= deadline) { stopped = true; return evaluate(c); }
    // Draw checks use the full replayed history, so search honors repetition.
    if (c.isDraw()) return 0;
    if (depth <= 0 && (difficulty === 'normal' || extension >= 2)) return evaluate(c);
    const all = ordered(c);
    if (!all.length) return c.isCheck() ? -100000 + ply : 0;
    let moves = all;
    if (depth <= 0 && !c.isCheck()) {
      const stand = evaluate(c); if (stand >= beta) return beta; alpha = Math.max(alpha, stand);
      moves = all.filter(m => m.captured || m.promotion);
    }
    for (const m of moves) {
      c.move(input(m)); const score = m.san.endsWith('#') ? 100000 - ply :
        -search(depth - 1, -beta, -alpha, ply + 1, depth <= 0 ? extension + 1 : extension);
      c.undo(); if (stopped) return alpha;
      if (score >= beta) return beta; alpha = Math.max(alpha, score);
    }
    return alpha;
  }
  for (let depth = 1; depth <= (hard ? CHESS_HARD_BOT_SEARCH.maxDepth : 2); depth++) {
    let roundBest = best, scoreBest = -Infinity;
    const candidates = [best, ...root.filter(m => m !== best)];
    for (const m of candidates) {
      c.move(input(m));
      const score = m.san.endsWith('#') ? 99999 : -search(depth - 1, -100000, -scoreBest, 1);
      c.undo(); if (stopped) break;
      if (score > scoreBest) { scoreBest = score; roundBest = m; }
      if (score >= 99999) return input(m);
    }
    if (!stopped) best = roundBest;
    if (stopped) break;
  }
  return input(best);
}
export function describeChessPosition(c: Chess, color: Color, resigned = false): Position {
  let outcome: Outcome = 'playing', reason = '';
  if (resigned) { outcome = 'resigned'; reason = 'You resigned. No rewards are awarded.'; }
  else if (c.isCheckmate()) { outcome = c.turn() === color ? 'loss' : 'win'; reason = 'Checkmate'; }
  else if (c.isStalemate()) { outcome = 'draw'; reason = 'Stalemate'; }
  else if (c.isInsufficientMaterial()) { outcome = 'draw'; reason = 'Insufficient material'; }
  else if (c.isThreefoldRepetition()) { outcome = 'draw'; reason = 'Threefold repetition'; }
  const history = c.history({ verbose: true }), last = history.at(-1);
  return {
    fen: c.fen(), moves: history.map(m => m.san), turn: c.turn(), check: c.isCheck(),
    legal_moves: outcome === 'playing' ? c.moves({ verbose: true }).map(input) : [],
    outcome, reason, last_move: last ? { ...input(last), san: last.san } : null, captures: capturedPieces(history),
  };
}
export function startChess(difficulty: Difficulty, color: Color): Position {
  const c = new Chess();
  if (color === 'b') c.move(chooseBot(c, difficulty));
  return describeChessPosition(c, color);
}
export function advanceChess(position: Position, difficulty: Difficulty, color: Color, move?: MoveInput, resign = false): Position {
  const c = new Chess();
  for (const san of position.moves) c.move(san);
  if (c.fen() !== position.fen) throw new Error('Saved chess position is inconsistent');
  if (describeChessPosition(c, color).outcome !== 'playing' || position.outcome !== 'playing') throw new Error('This Chess game has finished');
  if (resign) return describeChessPosition(c, color, true);
  if (c.turn() !== color) throw new Error('Wait for your turn');
  if (!move) throw new Error('Select a legal move');
  try { c.move({ from: move.from as Square, to: move.to as Square, ...(move.promotion ? { promotion: move.promotion } : {}) }); }
  catch { throw new Error('That move is not legal. Select a highlighted square.'); }
  const afterPlayer = describeChessPosition(c, color);
  if (afterPlayer.outcome !== 'playing') return afterPlayer;
  if (botWouldForfeit(c, color)) return { ...afterPlayer, outcome: 'win', reason: 'The den bot resigned because it was materially behind.', legal_moves: [] };
  c.move(chooseBot(c, difficulty));
  return describeChessPosition(c, color);
}
