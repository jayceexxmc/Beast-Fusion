import { Chess, type Move, type Square } from 'chess.js';
import { CHESS_HARD_BOT_SEARCH } from '@workspace/game-engines';
import type {
  ChessCapture,
  ChessColor,
  ChessDifficulty,
  ChessMove,
  ChessOutcome,
  ChessPosition,
} from './chess-db';

const VALUE = { p: 100, n: 320, b: 335, r: 500, q: 900, k: 0 } as const;

function randomInt(max: number): number {
  if (!Number.isInteger(max) || max < 1) throw new Error('Invalid random range');
  if (!globalThis.crypto?.getRandomValues) return Math.floor(Math.random() * max);
  const bound = Math.floor(0x1_0000_0000 / max) * max;
  const value = new Uint32Array(1);
  do { crypto.getRandomValues(value); } while (value[0]! >= bound);
  return value[0]! % max;
}

function capturedPieces(history: Move[]): ChessCapture[] {
  return history.flatMap((move) => move.captured
    ? [{ by: move.color as ChessColor, piece: move.captured as ChessCapture['piece'] }]
    : []);
}

function input(move: Move): ChessMove {
  return { from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion as ChessMove['promotion'] } : {}) };
}

function evaluate(chess: Chess): number {
  let score = 0;
  const board = chess.board();
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const piece = board[row]?.[col];
    if (!piece) continue;
    const rank = piece.color === 'w' ? 7 - row : row;
    const center = 7 - (Math.abs(col - 3.5) + Math.abs(row - 3.5));
    const bonus = piece.type === 'p' ? rank * 8 + center * 2
      : piece.type === 'n' || piece.type === 'b' ? center * 10
        : piece.type === 'k' ? -center * 5 : center * 2;
    score += (piece.color === 'w' ? 1 : -1) * (VALUE[piece.type] + bonus);
  }
  return score * (chess.turn() === 'w' ? 1 : -1);
}

function botWouldForfeit(chess: Chess, humanColor: ChessColor): boolean {
  const botColor: ChessColor = humanColor === 'w' ? 'b' : 'w';
  if (chess.turn() !== botColor || chess.isCheckmate() || chess.isStalemate() || chess.isDraw()) return false;
  const pieces = chess.board().flat().filter((piece): piece is NonNullable<typeof piece> => piece !== null);
  const botPieces = pieces.filter((piece) => piece.color === botColor);
  const humanPieces = pieces.filter((piece) => piece.color === humanColor);
  const material = (color: ChessColor) => pieces.filter((piece) => piece.color === color)
    .reduce((sum, piece) => sum + VALUE[piece.type], 0);
  const gap = material(humanColor) - material(botColor);
  return (botPieces.length <= 2 && humanPieces.length > botPieces.length && gap >= 200)
    || (gap >= 500 && evaluate(chess) <= -1400);
}

function ordered(chess: Chess): Move[] {
  return chess.moves({ verbose: true }).sort((a, b) => {
    const priority = (move: Move) => (move.san.endsWith('#') ? 100000 : 0)
      + (move.captured ? 10 * VALUE[move.captured] - VALUE[move.piece] : 0)
      + (move.promotion ? VALUE[move.promotion] : 0)
      + (move.san.includes('+') ? 40 : 0);
    return priority(b) - priority(a);
  });
}

function chooseBot(chess: Chess, difficulty: ChessDifficulty): ChessMove {
  if (difficulty === 'easy') {
    const legal = chess.moves({ verbose: true });
    if (!legal.length) throw new Error('No legal bot moves');
    return input(legal[randomInt(legal.length)]!);
  }
  const root = ordered(chess);
  if (!root.length) throw new Error('No legal bot moves');
  const hard = difficulty === 'hard';
  const deadline = Date.now() + (hard ? CHESS_HARD_BOT_SEARCH.timeMs : 150);
  const maxNodes = hard ? CHESS_HARD_BOT_SEARCH.maxNodes : 2500;
  let nodes = 0, stopped = false, best = root[0]!;
  function search(depth: number, alpha: number, beta: number, ply: number, extension = 0): number {
    if (++nodes > maxNodes || Date.now() >= deadline) { stopped = true; return evaluate(chess); }
    if (chess.isDraw()) return 0;
    if (depth <= 0 && (difficulty === 'normal' || extension >= 2)) return evaluate(chess);
    const all = ordered(chess);
    if (!all.length) return chess.isCheck() ? -100000 + ply : 0;
    let moves = all;
    if (depth <= 0 && !chess.isCheck()) {
      const stand = evaluate(chess);
      if (stand >= beta) return beta;
      alpha = Math.max(alpha, stand);
      moves = all.filter((move) => move.captured || move.promotion);
    }
    for (const move of moves) {
      chess.move(input(move));
      const score = move.san.endsWith('#') ? 100000 - ply
        : -search(depth - 1, -beta, -alpha, ply + 1, depth <= 0 ? extension + 1 : extension);
      chess.undo();
      if (stopped) return alpha;
      if (score >= beta) return beta;
      alpha = Math.max(alpha, score);
    }
    return alpha;
  }
  for (let depth = 1; depth <= (hard ? CHESS_HARD_BOT_SEARCH.maxDepth : 2); depth++) {
    let roundBest = best, scoreBest = -Infinity;
    for (const move of [best, ...root.filter((candidate) => candidate !== best)]) {
      chess.move(input(move));
      const score = move.san.endsWith('#') ? 99999 : -search(depth - 1, -100000, -scoreBest, 1);
      chess.undo();
      if (stopped) break;
      if (score > scoreBest) { scoreBest = score; roundBest = move; }
      if (score >= 99999) return input(move);
    }
    if (!stopped) best = roundBest;
    if (stopped) break;
  }
  return input(best);
}

function describe(chess: Chess, color: ChessColor, resigned = false): ChessPosition {
  let outcome: ChessOutcome = 'playing', reason = '';
  if (resigned) { outcome = 'resigned'; reason = 'You resigned. No rewards are awarded.'; }
  else if (chess.isCheckmate()) { outcome = chess.turn() === color ? 'loss' : 'win'; reason = 'Checkmate'; }
  else if (chess.isStalemate()) { outcome = 'draw'; reason = 'Stalemate'; }
  else if (chess.isInsufficientMaterial()) { outcome = 'draw'; reason = 'Insufficient material'; }
  else if (chess.isThreefoldRepetition()) { outcome = 'draw'; reason = 'Threefold repetition'; }
  const history = chess.history({ verbose: true });
  const last = history.at(-1);
  return {
    fen: chess.fen(),
    moves: history.map((move) => move.san),
    turn: chess.turn() as ChessColor,
    check: chess.isCheck(),
    legal_moves: outcome === 'playing' ? chess.moves({ verbose: true }).map(input) : [],
    outcome,
    reason,
    last_move: last ? { ...input(last), san: last.san } : null,
    captures: capturedPieces(history),
  };
}

function chessFromPosition(position: ChessPosition): Chess {
  const chess = new Chess();
  try {
    for (const san of position.moves) chess.move(san);
  } catch {
    throw new Error('Saved Chess position is inconsistent');
  }
  if (chess.fen() !== position.fen) throw new Error('Saved Chess position is inconsistent');
  return chess;
}

export function advanceOfflineChess(
  position: ChessPosition,
  difficulty: ChessDifficulty,
  color: ChessColor,
  move?: ChessMove,
  resign = false,
): ChessPosition {
  const chess = chessFromPosition(position);
  if (describe(chess, color).outcome !== 'playing' || position.outcome !== 'playing') {
    throw new Error('This Chess game has finished');
  }
  if (resign) return describe(chess, color, true);
  if (chess.turn() !== color) throw new Error('Wait for your turn');
  if (!move) throw new Error('Select a legal move');
  try {
    chess.move({
      from: move.from as Square,
      to: move.to as Square,
      ...(move.promotion ? { promotion: move.promotion } : {}),
    });
  } catch {
    throw new Error('That move is not legal. Select a highlighted square.');
  }
  const afterPlayer = describe(chess, color);
  if (afterPlayer.outcome !== 'playing') return afterPlayer;
  if (botWouldForfeit(chess, color)) {
    return { ...afterPlayer, outcome: 'win', reason: 'The den bot resigned because it was materially behind.', legal_moves: [] };
  }
  chess.move(chooseBot(chess, difficulty));
  return describe(chess, color);
}
