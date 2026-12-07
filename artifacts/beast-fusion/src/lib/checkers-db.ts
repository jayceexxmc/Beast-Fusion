import { requireDb } from './beast-db';
export type CheckersDifficulty = 'easy' | 'normal' | 'hard';
export type CheckersColor = 'r' | 'b';
export type CheckersMove = { path: number[]; captures: number[] };
export type CheckersPosition = {
  board: number[]; turn: CheckersColor; legal_moves: CheckersMove[]; repetitions: Record<string, number>;
  moves: (CheckersMove & { color: CheckersColor })[]; quiet: number;
  outcome: 'playing' | 'win' | 'loss' | 'draw' | 'resigned'; reason: string;
};
export type CheckersState = {
  game: null | { id: string; number: number; difficulty: CheckersDifficulty; color: CheckersColor; biome_catalog_version?: number; position: CheckersPosition; version: number; finished_at: string | null;
    receipt: null | { account_xp: number; coins: number; level_before: number; level_after: number } };
  duplicate: boolean;
  stats: { played: number; wins: number; losses: number; draws: number; modes: { mode: CheckersDifficulty; played: number; wins: number; losses: number; draws: number }[] };
  rewards: Record<CheckersDifficulty, Record<'win' | 'loss' | 'draw' | 'resigned', { account_xp: number; coins: number }>>;
};
async function request(action: string, body?: unknown): Promise<CheckersState> {
  const { data, error } = await requireDb().auth.getSession();
  if (error || !data.session) throw Error('Sign in to play Checkers.');
  let response: Response;
  try { response = await fetch(`${import.meta.env.BASE_URL}api/beast/checkers/${action}`, {
    method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${data.session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(25000),
  }); } catch { throw Error('Could not reach Checkers. Reconnect to restore your saved game.'); }
  const value = await response.json().catch(() => null);
  if (!response.ok || !value) throw Error(value?.error || 'Checkers could not be loaded.');
  return value as CheckersState;
}
export const checkersState = () => request('state');
export const checkersStart = (difficulty: CheckersDifficulty, color: CheckersColor, requestId: string) =>
  request('start', { difficulty, color, request_id: requestId });
export const checkersMove = (id: string, version: number, path: number[], requestId: string) =>
  request('move', { game_id: id, version, path, request_id: requestId });
export const checkersResign = (id: string, version: number, requestId: string) =>
  request('resign', { game_id: id, version, request_id: requestId });
export const checkersOfflineComplete = (id: string, moves: CheckersPosition['moves'], resign: boolean, requestId: string) =>
  request('offline-complete', { game_id: id, moves, resign, request_id: requestId });
