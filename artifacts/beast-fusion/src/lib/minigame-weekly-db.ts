import { requireDb } from './beast-db';
import type { YouKnowWeeklyReward } from './youknow-weekly-db';
import type { WeeklyBoardKey } from './minigame-weekly-config';

export {
  isWeeklyMinigame,
  weeklyBoardHref,
  weeklyBoardInfo,
  weeklyBoardKey,
  weeklyBoardOptions,
  WEEKLY_MINIGAMES,
} from './minigame-weekly-config';
export type { WeeklyBoardInfo, WeeklyBoardKey, WeeklyMinigame } from './minigame-weekly-config';
export type MinigameWeeklyEntry = { position: number; user_id: string; username: string; wins: number; won_coins?: number; score?: number; reward: YouKnowWeeklyReward };
export type MinigameWeeklyState = {
  game: WeeklyBoardKey; week_start: string; week_end: string; server_time: string; standings_updated_at?: string | null; settled: boolean;
  weeks: { week_start: string; settled: boolean }[];
  leaderboard: MinigameWeeklyEntry[];
  own: { position: number | null; wins: number; won_coins?: number; score?: number; reward: YouKnowWeeklyReward | null; prize: { message_id: string; claimed: boolean } | null };
  registered_players?: number; weekly_reward_threshold?: number; weekly_rewards_active?: boolean;
  consolation_prize?: { message_id: string; claimed: boolean } | null;
  mythic_pool_size: number;
};
export async function loadMinigameWeekly(game: WeeklyBoardKey, week?: string): Promise<MinigameWeeklyState> {
  const { data, error } = await requireDb().rpc('bf_minigame_weekly_state', { p_game: game, ...(week ? { p_week: week } : {}) });
  if (error) throw new Error(error.message);
  return data;
}
