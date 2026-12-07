import { requireDb } from './beast-db';

export type ChessDifficulty = 'easy' | 'normal' | 'hard';
export type ChessColor = 'w' | 'b';
export type ChessMove = { from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' };
export type ChessOutcome = 'playing' | 'win' | 'loss' | 'draw' | 'resigned';
export type ChessCapture = { by: ChessColor; piece: 'p' | 'n' | 'b' | 'r' | 'q' };
export type ChessReceipt = { account_xp: number; coins: number; level_before: number; level_after: number };
export type ChessPosition = {
  fen: string; moves: string[]; turn: ChessColor; check: boolean;
  legal_moves: ChessMove[]; outcome: ChessOutcome; reason: string;
  last_move: (ChessMove & { san: string }) | null;
  captures?: ChessCapture[];
};
export type ChessGame = {
  id: string; number: number; difficulty: ChessDifficulty; color: ChessColor;
  biome_catalog_version?: number;
  position: ChessPosition; version: number; finished_at: string | null; receipt: ChessReceipt | null;
};
export type ChessState = {
  game: ChessGame | null; duplicate: boolean;
  stats: { completed: number; wins: number; losses: number; draws: number;
    by_difficulty: Record<ChessDifficulty, { played: number; wins: number; losses: number; draws: number }> };
  rewards: Record<ChessDifficulty, Record<'win' | 'loss' | 'draw' | 'resigned', { account_xp: number; coins: number }>>;
};
export class ChessError extends Error {
  constructor(message: string, public status = 0) { super(message); }
}
async function request(action: string, body?: unknown): Promise<ChessState> {
  const { data, error } = await requireDb().auth.getSession();
  if (error || !data.session) throw new ChessError('Sign in to play Chess.', 401);
  let response: Response;
  try {
    response = await fetch(`${import.meta.env.BASE_URL}api/beast/chess/${action}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${data.session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(25000),
    });
  } catch { throw new ChessError('Could not reach Chess. Reconnect to restore your saved game.'); }
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new ChessError(value?.error || 'Chess request failed.', response.status);
  if (!value) throw new ChessError('Chess returned an empty response.');
  return value as ChessState;
}
export const chessState = () => request('state');
export const chessStart = (difficulty: ChessDifficulty, color: ChessColor, requestId: string) =>
  request('start', { difficulty, color, request_id: requestId });
export const chessMove = (id: string, version: number, move: ChessMove, requestId: string) =>
  request('move', { game_id: id, version, move, request_id: requestId });
export const chessResign = (id: string, version: number, requestId: string) =>
  request('resign', { game_id: id, version, request_id: requestId });
export const chessOfflineComplete = (id: string, moves: string[], resign: boolean, requestId: string) =>
  request('offline-complete', { game_id: id, moves, resign, request_id: requestId });
