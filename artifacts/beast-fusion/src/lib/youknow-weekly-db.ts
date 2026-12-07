import { requireDb } from './beast-db';

export type YouKnowWeeklyReward = { coins: number; mythics: number; blessed_crates?: number; unowned_cards?: number };
export type YouKnowWeeklyEntry = {
  position: number; user_id: string; username: string; won_coins: number; wins: number;
  reward: YouKnowWeeklyReward;
};
export type YouKnowWeeklyState = {
  week_start: string; week_end: string; server_time: string; standings_updated_at?: string | null; settled: boolean;
  weeks: { week_start: string; settled: boolean }[];
  leaderboard: YouKnowWeeklyEntry[];
  own: {
    position: number | null; won_coins: number; wins: number;
    reward: YouKnowWeeklyReward | null;
    prize: { message_id: string; claimed: boolean } | null;
  };
  registered_players?: number; weekly_reward_threshold?: number; weekly_rewards_active?: boolean;
  consolation_prize?: { message_id: string; claimed: boolean } | null;
  mythic_pool_size: number;
};
export async function loadYouKnowWeekly(week?: string): Promise<YouKnowWeeklyState> {
  const { data, error } = await requireDb().rpc('bf_youknow_weekly_state', week ? { p_week: week } : {});
  if (error) throw new Error(error.message);
  return data;
}
