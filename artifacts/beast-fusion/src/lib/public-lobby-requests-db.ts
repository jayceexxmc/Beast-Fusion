import { requireDb } from './beast-db';

export type LobbyRequestGame = 'arena' | 'complex';
export type PublicLobbyIncomingRequest = {
  id: string;
  game: LobbyRequestGame;
  lobby_id: string;
  guest_user_id: string;
  guest_name: string;
  guest_avatar_url: string | null;
  guest_avatar_border: string | null;
  guest_avatar_hat: string | null;
  expires_at: string;
};
export type PublicLobbyOutgoingRequest = {
  id: string;
  game: LobbyRequestGame;
  lobby_id: string;
  status: 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled';
  deck_id: string;
  accepted_at: string | null;
  host_user_id: string;
  host_name: string;
  host_avatar_url: string | null;
  host_avatar_border: string | null;
  host_avatar_hat: string | null;
  expires_at: string;
};
export type PublicLobbyHostResult = {
  id: string;
  game: LobbyRequestGame;
  lobby_id: string;
  status: 'declined' | 'expired';
  accepted_at: string | null;
  guest_user_id: string;
  guest_name: string;
  guest_avatar_url: string | null;
  guest_avatar_border: string | null;
  guest_avatar_hat: string | null;
  responded_at: string;
};
export type PublicLobbyRequestState = {
  incoming: PublicLobbyIncomingRequest[];
  outgoing: PublicLobbyOutgoingRequest | null;
  host_result: PublicLobbyHostResult | null;
};

export async function requestPublicLobbyJoin(game: LobbyRequestGame, lobbyId: string, deckId: string) {
  const { data, error } = await requireDb().rpc('bf_public_lobby_join_request', {
    p_game: game,
    p_lobby: lobbyId,
    p_deck: deckId,
  });
  if (error) throw new Error(error.message);
  return data as { id: string; game: LobbyRequestGame; lobby_id: string; status: 'pending'; expires_at: string };
}

export async function publicLobbyRequestState(): Promise<PublicLobbyRequestState> {
  const { data, error } = await requireDb().rpc('bf_public_lobby_request_state');
  if (error) throw new Error(error.message);
  return data as PublicLobbyRequestState;
}

export async function respondToPublicLobbyRequest(id: string, response: 'accept' | 'decline' | 'cancel') {
  const { data, error } = await requireDb().rpc('bf_public_lobby_request_respond', {
    p_request: id,
    p_response: response,
  });
  if (error) throw new Error(error.message);
  return data as { id: string; game: LobbyRequestGame; lobby_id: string; status: string; expires_at: string };
}

export async function acknowledgePublicLobbyRequest(id: string) {
  const { error } = await requireDb().rpc('bf_public_lobby_request_ack', { p_request: id });
  if (error) throw new Error(error.message);
}

export async function completePublicLobbyJoin(id: string) {
  const { error } = await requireDb().rpc('bf_public_lobby_request_joined', { p_request: id });
  if (error) throw new Error(error.message);
}

export async function joinPublicComplexLobby(matchId: string, deckId: string) {
  const db = requireDb();
  const { data, error } = await db.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again to join this Complex Mode room.');
  const response = await fetch('/api/beast/complex-mode/join_public', {
    method: 'POST',
    credentials: 'include',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ match_id: matchId, deck_id: deckId }),
  });
  const result = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok) throw new Error(result?.error || `Could not join the Complex Mode room (${response.status}).`);
}
