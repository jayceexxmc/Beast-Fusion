import { Chess } from 'chess.js';
import {
  describeChessPosition, type MoveInput as ChessMoveInput, type Position as ChessPosition,
} from './chess-engine';
import {
  applyCheckersMove, legalMoves, startCheckers, type Move as CheckersMove, type Position as CheckersPosition,
} from './checkers-engine';
import type { MiniResult, MiniState } from '@workspace/game-engines';
import { GameError } from './minigames-service';

export type BoardMove = ChessMoveInput | { path: number[] };
export const BOARD_MOVE_TIMEOUT_MS = 3 * 60_000;
const BOARD_DISCONNECT_TIMEOUT_MS = 45_000;

export type BoardResignationCause = 'left the room' | 'lost connection' | 'ran out of time';
type BoardResignationSeat = {
  seat: number;
  is_bot: boolean;
  forfeited?: boolean;
  control_bot?: boolean;
  last_seen_at: string;
};

export function boardResignationDue(
  state: Pick<MiniState, 'game' | 'current_seat' | 'deadline' | 'results'>,
  seats: BoardResignationSeat[],
  now = Date.now(),
): { seat: number; cause: BoardResignationCause } | null {
  if ((state.game !== 'chess' && state.game !== 'checkers') || state.results) return null;
  const left = seats.find((seat) => !seat.is_bot && seat.forfeited);
  if (left) return { seat: left.seat, cause: 'left the room' };
  const disconnected = seats
    .filter((seat) => !seat.is_bot && (seat.control_bot || now - Date.parse(seat.last_seen_at) > BOARD_DISCONNECT_TIMEOUT_MS))
    .sort((a, b) => Date.parse(a.last_seen_at) - Date.parse(b.last_seen_at))[0];
  if (disconnected) return { seat: disconnected.seat, cause: 'lost connection' };
  const deadlineAt = Date.parse(state.deadline);
  if (state.current_seat != null && Number.isFinite(deadlineAt) && deadlineAt <= now) {
    return { seat: state.current_seat, cause: 'ran out of time' };
  }
  return null;
}

function nextMoveDeadline() {
  return new Date(Date.now() + BOARD_MOVE_TIMEOUT_MS).toISOString();
}

export function initializeBoardRoom(state: MiniState): MiniState {
  if (state.game === 'chess') {
    const position = describeChessPosition(new Chess(), 'w');
    return { ...state, chess_position: position, current_seat: firstSeat(state), deadline: nextMoveDeadline() };
  }
  if (state.game === 'checkers') {
    const position = startCheckers('normal', 'r');
    return { ...state, checkers_position: position, current_seat: firstSeat(state), deadline: nextMoveDeadline() };
  }
  return state;
}

function firstSeat(state: MiniState) {
  return [...state.players].sort((a, b) => a.seat - b.seat)[0]?.seat ?? null;
}

function resultsFor(state: MiniState, winner: number | null): MiniResult[] {
  const players = [...state.players].sort((a, b) => a.seat - b.seat);
  return players.map((player) => ({
    seat: player.seat,
    outcome: winner === null ? 'draw' : player.seat === winner ? 'win' : 'loss',
    coins: winner === null ? 10 : player.seat === winner ? 20 : 5,
    bet: 0,
  }));
}

function endBoardGame(state: MiniState, winner: number | null, reason: string): MiniState {
  return {
    ...state,
    current_seat: null,
    results: resultsFor(state, winner),
    message: winner === null ? `Draw — ${reason}.` : `${state.players.find((player) => player.seat === winner)?.name ?? 'Player'} wins — ${reason}.`,
    deadline: nextMoveDeadline(),
  };
}

function playChess(state: MiniState, seat: number, move: BoardMove): MiniState {
  const saved = state.chess_position as ChessPosition | undefined;
  if (!saved || !('from' in move) || !('to' in move)
    || !/^[a-h][1-8]$/.test(move.from) || !/^[a-h][1-8]$/.test(move.to)) {
    throw new GameError('Choose a legal Chess move.');
  }
  const players = [...state.players].sort((a, b) => a.seat - b.seat);
  const whiteSeat = players[0]?.seat;
  const expectedSeat = saved.turn === 'w' ? whiteSeat : players[1]?.seat;
  if (seat !== expectedSeat) throw new GameError('It is the other player’s turn.');

  const chess = new Chess();
  for (const san of saved.moves) chess.move(san);
  try {
    chess.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
  } catch {
    throw new GameError('That is not a legal Chess move.');
  }
  const position = describeChessPosition(chess, 'w');
  const next: MiniState = {
    ...state,
    step: state.step + 1,
    chess_position: position,
    current_seat: position.outcome === 'playing'
      ? position.turn === 'w' ? whiteSeat ?? null : players[1]?.seat ?? null
      : null,
    deadline: nextMoveDeadline(),
    message: position.outcome === 'playing' ? `${position.turn === 'w' ? 'White' : 'Black'} to move.` : position.reason,
  };
  if (position.outcome === 'playing') return next;
  const winner = position.outcome === 'draw' ? null : position.outcome === 'win' ? whiteSeat ?? null : players[1]?.seat ?? null;
  return { ...endBoardGame(next, winner, position.reason), chess_position: position };
}

function samePath(a: number[], b: number[]) {
  return a.length === b.length && a.every((square, index) => square === b[index]);
}

function playCheckers(state: MiniState, seat: number, move: BoardMove): MiniState {
  const saved = state.checkers_position as CheckersPosition | undefined;
  if (!saved || !('path' in move) || !Array.isArray(move.path)
    || move.path.length < 2 || move.path.length > 13
    || move.path.some((square) => !Number.isInteger(square) || square < 0 || square > 63)) {
    throw new GameError('Choose a legal Checkers move.');
  }
  const players = [...state.players].sort((a, b) => a.seat - b.seat);
  const expectedSeat = saved.turn === 'r' ? players[0]?.seat : players[1]?.seat;
  if (seat !== expectedSeat) throw new GameError('It is the other player’s turn.');
  const legal = legalMoves(saved.board, saved.turn);
  const chosen = legal.find((candidate) => samePath(candidate.path, move.path));
  if (!chosen) throw new GameError('That is not a legal Checkers move.');

  const board = applyCheckersMove(saved.board, chosen);
  const nextTurn = saved.turn === 'r' ? 'b' : 'r';
  const nextLegal = legalMoves(board, nextTurn);
  const quiet = chosen.captures.length ? 0 : saved.quiet + 1;
  const repetitions = { ...saved.repetitions };
  const signature = `${board.join('')}${nextTurn}`;
  repetitions[signature] = (repetitions[signature] ?? 0) + 1;
  const moves = [...saved.moves, { color: saved.turn, path: chosen.path, captures: chosen.captures }];
  const draw = quiet >= 80 || repetitions[signature]! >= 3;
  const winnerColor = nextLegal.length ? null : saved.turn;
  const outcome = draw ? 'draw' : winnerColor ? winnerColor === 'r' ? 'win' : 'loss' : 'playing';
  const reason = draw ? quiet >= 80 ? '80 quiet moves' : 'threefold repetition'
    : winnerColor ? 'The opponent has no legal moves' : '';
  const position: CheckersPosition = {
    board, turn: nextTurn, legal_moves: nextLegal, moves, outcome, reason, quiet, repetitions,
  };
  const next: MiniState = {
    ...state,
    step: state.step + 1,
    checkers_position: position,
    current_seat: outcome === 'playing' ? nextTurn === 'r' ? players[0]?.seat ?? null : players[1]?.seat ?? null : null,
    deadline: nextMoveDeadline(),
    message: outcome === 'playing' ? `${nextTurn === 'r' ? 'Red' : 'Black'} to move.` : reason,
  };
  if (outcome === 'playing') return next;
  const winner = outcome === 'draw' ? null : winnerColor === 'r' ? players[0]?.seat ?? null : players[1]?.seat ?? null;
  return { ...endBoardGame(next, winner, reason), checkers_position: position };
}

export function playBoardRoom(state: MiniState, seat: number, move: BoardMove): MiniState {
  if (state.results) throw new GameError('This game has already ended.');
  if (state.current_seat !== seat) throw new GameError('It is the other player’s turn.');
  if (state.game === 'chess') return playChess(state, seat, move);
  if (state.game === 'checkers') return playCheckers(state, seat, move);
  throw new GameError('This room is not a Chess or Checkers game.');
}

export function forfeitBoardRoom(
  state: MiniState,
  forfeitingSeat: number,
  cause: BoardResignationCause = 'left the room',
): MiniState {
  if (state.game !== 'chess' && state.game !== 'checkers') {
    throw new GameError('This room is not a Chess or Checkers game.');
  }
  if (state.results) return state;
  const opponent = state.players.find((player) => player.seat !== forfeitingSeat);
  const resigningPlayer = state.players.find((player) => player.seat === forfeitingSeat);
  if (!opponent) throw new GameError('The other player is not in this room.');
  const reason = cause === 'left the room'
    ? `${resigningPlayer?.name ?? 'The other player'} resigned by leaving the room`
    : cause === 'lost connection'
      ? `${resigningPlayer?.name ?? 'The other player'} resigned after losing connection`
      : `${resigningPlayer?.name ?? 'The other player'} resigned after the 3-minute move timer expired`;
  return endBoardGame(state, opponent.seat, reason);
}
