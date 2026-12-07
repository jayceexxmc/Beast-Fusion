import { requireDb } from './beast-db';
import type { BfaProfileShowcaseEntry } from './bfa-profile-showcase-db';
import type { ProfileFakimalShowcaseEntry } from '@workspace/api-client-react';

export type FriendProfile = {
  user_id: string; username: string; avatar_url: string | null;
  avatar_border: string | null; avatar_hat: string | null;
  level: number; total_xp: number; wins: number; losses: number; matches_played: number;
  collection_size: number; bfa_graded_cards?: BfaProfileShowcaseEntry[];
  fakimal_showcase?: ProfileFakimalShowcaseEntry[]; created_at?: string;
};
export type FriendRequestRow = Pick<FriendProfile, 'user_id' | 'username' | 'avatar_url' | 'avatar_border' | 'avatar_hat' | 'level'> & { created_at: string };
export type FriendsState = { friends: FriendProfile[]; incoming: FriendRequestRow[]; outgoing: FriendRequestRow[] };

export async function loadFriendsState(): Promise<FriendsState> {
  const { data, error } = await requireDb().rpc('bf_friends_state');
  if (error) throw new Error(error.message);
  const result = data as Partial<FriendsState> | null;
  return { friends: result?.friends ?? [], incoming: result?.incoming ?? [], outgoing: result?.outgoing ?? [] };
}

export async function sendFriendRequest(username: string): Promise<{ status: 'sent' | 'pending' | 'accepted' | 'already_friends'; username: string }> {
  const { data, error } = await requireDb().rpc('bf_friend_send_request', { p_username: username });
  if (error) throw new Error(error.message);
  return data as { status: 'sent' | 'pending' | 'accepted' | 'already_friends'; username: string };
}

async function updateFriendRequest(rpc: string, userId: string) {
  const { data, error } = await requireDb().rpc(rpc, { p_requester: userId });
  if (error) throw new Error(error.message);
  return data as FriendsState;
}
export const acceptFriendRequest = (userId: string) => updateFriendRequest('bf_friend_accept', userId);
export const declineFriendRequest = (userId: string) => updateFriendRequest('bf_friend_decline', userId);

export async function removeFriend(userId: string) {
  const { data, error } = await requireDb().rpc('bf_friend_remove', { p_friend: userId });
  if (error) throw new Error(error.message);
  return data as FriendsState;
}

export async function loadFriendProfile(userId: string): Promise<FriendProfile> {
  const { data, error } = await requireDb().rpc('bf_friend_profile', { p_friend: userId });
  if (error) throw new Error(error.message);
  return data as FriendProfile;
}

export async function loadMinigameOpponentProfile(roomId: string, userId: string): Promise<FriendProfile> {
  const { data, error } = await requireDb().rpc('bf_minigame_opponent_profile', { p_room: roomId, p_opponent: userId });
  if (error) throw new Error(error.message);
  return data as FriendProfile;
}

export async function loadFriendAvatars(userIds: string[]) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return new Map<string, { avatar_url: string | null; avatar_border: string | null; avatar_hat: string | null }>();
  const db = requireDb();
  const { data, error } = await db.auth.getSession();
  if (error) throw new Error(error.message);
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again to view friend avatars.');
  const query = new URLSearchParams({ ids: ids.join(','), scope: 'friends' });
  const response = await fetch(`/api/beast/player-avatars?${query}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error('Friend avatars are temporarily unavailable.');
  const body = await response.json() as {
    avatars?: { user_id: string; avatar_url: string | null; avatar_border: string | null; avatar_hat: string | null }[];
  };
  return new Map((body.avatars ?? []).map((avatar) => [avatar.user_id, avatar]));
}

export async function loadOnlineOpponentProfile(matchId: string, userId: string): Promise<FriendProfile> {
  const { data, error } = await requireDb().rpc('bf_online_opponent_profile', { p_match_id: matchId, p_opponent_id: userId });
  if (error) throw new Error(error.message);
  return data as FriendProfile;
}
