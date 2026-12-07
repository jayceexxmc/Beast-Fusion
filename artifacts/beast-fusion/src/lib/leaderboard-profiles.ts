import { requireDb } from './beast-db';
import type { GetLeaderboardPlayerProfileGame, LeaderboardPlayerProfile } from '@workspace/api-client-react';

export type LeaderboardGame = GetLeaderboardPlayerProfileGame;
export type LeaderboardProfile = LeaderboardPlayerProfile;

export function leaderboardProfileHref(userId: string, game: LeaderboardGame, week?: string) {
  const query = new URLSearchParams({ game });
  if (week) query.set('week', week);
  return `/players/${encodeURIComponent(userId)}?${query}`;
}

export async function loadLeaderboardProfile(userId: string, search: string): Promise<LeaderboardProfile> {
  const { data } = await requireDb().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in to view this player.');
  const source = new URLSearchParams(search);
  const query = new URLSearchParams();
  query.set('user_id', userId);
  for (const key of ['game', 'week']) {
    const value = source.get(key);
    if (value) query.set(key, value);
  }
  const response = await fetch(`/api/beast/player-profile?${query}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await response.json() as { profile?: LeaderboardProfile; error?: string };
  if (!response.ok) throw new Error(body.error || 'Player profile is temporarily unavailable.');
  if (!body.profile || body.profile.user_id !== userId) throw new Error('The player profile response was incomplete.');
  return body.profile;
}
