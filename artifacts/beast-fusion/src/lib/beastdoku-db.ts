import { requireDb } from './beast-db';

export type BeastdokuDifficulty = 'easiest' | 'easy' | 'normal';
export type BeastdokuReceipt = {
  account_xp: number; coins: number; level_before: number; level_after: number;
  variant_milestone?: {
    difficulty: BeastdokuDifficulty;
    win_count: number;
    wins_required: number;
    variant: {
      id: string; label: string; parent_name?: string | null;
      image_path?: string | null; standalone?: boolean;
    } | null;
  };
};
export type BeastdokuPuzzle = {
  id: string; number: number; difficulty: BeastdokuDifficulty;
  /** Missing only in older cached/offline sessions, which retain catalog 1. */
  biome_catalog_version?: number;
  givens: number[]; board: number[]; version: number;
  hints_remaining: number; hinted_cells: number[]; checked_cells?: number[];
  completed_at: string | null; receipt: BeastdokuReceipt | null;
};
export type BeastdokuState = {
  puzzle: BeastdokuPuzzle | null;
  stats: { completed: number; easiest_completed?: number; easy_completed: number; normal_completed: number };
  rewards: {
    easiest?: { account_xp: number; coins: number };
    easy: { account_xp: number; coins: number };
    normal: { account_xp: number; coins: number };
  };
};
export class BeastdokuError extends Error {
  constructor(message: string, public status = 0) { super(message); }
}
async function request(action: string, body?: unknown, difficulty?: BeastdokuDifficulty): Promise<BeastdokuState> {
  const { data, error } = await requireDb().auth.getSession();
  if (error || !data.session) throw new BeastdokuError('Sign in to play Beastdoku.', 401);
  let response: Response;
  try {
    const query = difficulty ? `?difficulty=${encodeURIComponent(difficulty)}` : '';
    response = await fetch(`${import.meta.env.BASE_URL}api/beast/beastdoku/${action}${query}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${data.session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch { throw new BeastdokuError('Could not reach Beastdoku. Check your connection and retry.'); }
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new BeastdokuError(value?.error || 'Beastdoku request failed.', response.status);
  if (!value) throw new BeastdokuError('Beastdoku returned an empty response.');
  return value as BeastdokuState;
}
export const beastdokuState = (difficulty?: BeastdokuDifficulty) => request('state', undefined, difficulty);
export const beastdokuStart = (difficulty: BeastdokuDifficulty, requestId: string, replaceId?: string) =>
  request('start', { difficulty, request_id: requestId, replace_id: replaceId ?? null });
export const beastdokuSave = (id: string, version: number, board: number[]) =>
  request('save', { puzzle_id: id, version, board });
export const beastdokuHint = (id: string, requestId: string) =>
  request('hint', { puzzle_id: id, request_id: requestId });
export const beastdokuComplete = (id: string, version: number, board: number[]) =>
  request('complete', { puzzle_id: id, version, board });
