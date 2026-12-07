import { requireDb } from './beast-db';

export type MonthlyLeagueGame = 'youknow' | 'blackjack' | 'chess' | 'checkers' | 'beastdoku' | 'connect_four' | 'trophy_wars';
export type MonthlyLeagueTrack = {
  game: MonthlyLeagueGame;
  wins: number;
  rank: 'Rookie' | 'Novice' | 'Pro' | 'Master' | 'Eternal';
  next_milestone: number;
  wins_to_next: number;
  next_reward: string;
  pending_rewards: number;
};
export type MonthlyLeagueState = {
  month_start: string;
  month_end: string;
  server_time: string;
  games: MonthlyLeagueTrack[];
};

export async function loadMonthlyMinigameLeagues(): Promise<MonthlyLeagueState> {
  const { data, error } = await requireDb().rpc('bf_minigame_league_state');
  if (error) throw new Error(error.message);
  return data as MonthlyLeagueState;
}
