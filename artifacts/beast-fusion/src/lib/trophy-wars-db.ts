import type { OwnedTrophy } from '@/components/trophies-ui';
import { cardImageUrl, requireDb } from '@/lib/beast-db';
import type { TrophyWarsBoardState, TrophyWarsClass, TrophyWarsForm } from '@/lib/trophy-wars-engine';

export type TrophyWarsRosterItem = {
  trophy_id: string;
  form: TrophyWarsForm;
  class: TrophyWarsClass;
};

export type TrophyWarsCoopMode = 'matchmaking' | 'friend' | 'bot';

export type TrophyWarsCoopLobby = {
  id: string;
  mode: TrophyWarsCoopMode;
  status: 'waiting' | 'starting' | 'started' | 'cancelled' | 'expired';
  host_name: string;
  invited_name: string | null;
  guest_name: string | null;
  expires_at: string;
  match_id: string | null;
  selection_deadline_at: string | null;
  my_confirmed: boolean;
  partner_confirmed: boolean;
  my_roster: Array<TrophyWarsRosterItem | null>;
};

export type TrophyWarsCoopLobbyResult = {
  lobby: TrophyWarsCoopLobby;
};

export type TrophyWarsTeamPreset = {
  slot: number;
  name: string;
  roster: TrophyWarsRosterItem[];
  updated_at: string;
};

export type TrophyWarsProgress = {
  trophy_id: string;
  wins: number;
  gold_unlocked_at: string | null;
  xp_total: number;
  upgrades_used: number;
};

export type TrophyWarsOwnedTrophy = OwnedTrophy & {
  acquired_at: string;
};

export type TrophyWarsPendingUpgrade = {
  request_id: string;
  source_trophy_id: string;
  source_form: 'normal' | 'monochrome' | 'invaluable';
  name: string;
  custom_prompt: string;
  status: 'pending';
};

export type TrophyWarsUpgradeInput = {
  request_id: string;
  source_trophy_id: string;
  source_form: 'normal' | 'monochrome' | 'invaluable';
  name: string;
  custom_prompt: string;
};

export type TrophyWarsUpgradeResult = {
  trophy: {
    id: string;
    name: string;
    image_path: string;
    xp_total: number;
    level: number;
    upgrades_used: number;
  };
  coins_spent: number;
};

export type TrophyWarsEvolutionRemakeReason =
  | 'prompt_mismatch'
  | 'visible_art_issues'
  | 'different_design';

export type TrophyWarsEvolutionAftercareItem = {
  upgrade_request_id: string;
  trophy_id: string;
  trophy_name: string;
  trophy_image_path: string;
  trophy_image_url: string;
  source_trophy_name: string;
  source_form: 'normal' | 'monochrome' | 'invaluable';
  evolved_at: string;
  evolution_fee: number;
  owned_quantity: number;
  can_revert: boolean;
  revert_block_reason: string | null;
  remake_request: {
    id: string;
    reason: TrophyWarsEvolutionRemakeReason;
    status: 'pending' | 'in_progress' | 'completed' | 'declined' | 'cancelled';
    admin_note: string | null;
    created_at: string;
  } | null;
};

export type AdminTrophyWarsEvolutionRemake = {
  id: string;
  upgrade_request_id: string;
  user_id: string;
  username: string | null;
  trophy_id: string;
  trophy_name: string;
  trophy_image_path: string;
  trophy_image_url: string;
  source_trophy_name: string;
  custom_prompt: string;
  reason: TrophyWarsEvolutionRemakeReason;
  status: 'pending' | 'in_progress';
  admin_note: string | null;
  created_at: string;
};

export type TrophyWarsLeaderboardEntry = {
  position: number;
  user_id: string;
  username: string;
  wins: number;
  knockouts: number;
  base_hits: number;
  score: number;
};

export type TrophyWarsPayout = {
  winner: 'north' | 'south';
  coins: number;
  xp: number;
  gems: number;
  knockouts: number;
  base_hits: number;
  forfeited: boolean;
  human_match_multiplier?: 1 | 2;
  human_match_coin_bonus?: number | null;
  weekend_multiplier?: 1 | 2;
};

export type TrophyWarsMatch = {
  id: string;
  status: 'active' | 'completed';
  co_op_status?: 'solo' | 'waiting' | 'playing' | 'bot';
  co_op_user_id?: string | null;
  co_op_invited_user_id?: string | null;
  co_op_left_user_id?: string | null;
  co_op_bot_user_id?: string | null;
  state: TrophyWarsBoardState & {
    stats?: Record<string, { knockouts: number; base_hits: number }>;
    last_event?: { kind: string; message?: string; outcome?: string; [key: string]: unknown };
    payout?: TrophyWarsPayout;
  };
  payout: TrophyWarsPayout | null;
  forfeited: boolean;
  created_at: string;
  completed_at: string | null;
};

export type TrophyWarsSnapshot = {
  current_user_id: string;
  gems: number;
  owned_trophies: TrophyWarsOwnedTrophy[];
  trophy_progress: TrophyWarsProgress[];
  pending_upgrade: TrophyWarsPendingUpgrade | null;
  teams: TrophyWarsTeamPreset[];
  match: TrophyWarsMatch | null;
  week_start: string;
  leaderboard: TrophyWarsLeaderboardEntry[];
};

type TrophyWarsRawSnapshot = Omit<TrophyWarsSnapshot, 'owned_trophies' | 'match'> & {
  owned_trophies: TrophyWarsOwnedTrophy[];
  match: Omit<TrophyWarsMatch, 'state'> & { state: TrophyWarsMatch['state'] } | null;
};

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

async function resolveImage(path: string | null | undefined, cache: Map<string, Promise<string>>) {
  if (!path) return '';
  const key = `shared:${path}`;
  let result = cache.get(key);
  if (!result) {
    result = cardImageUrl(key).then((url) => url ?? '');
    cache.set(key, result);
  }
  return result;
}

export async function loadTrophyWarsEvolutionAftercare(): Promise<TrophyWarsEvolutionAftercareItem[]> {
  const rows = await rpc<Omit<TrophyWarsEvolutionAftercareItem, 'trophy_image_url'>[]>(
    'bf_trophy_wars_evolution_aftercare_state',
  );
  const imageCache = new Map<string, Promise<string>>();
  return Promise.all((rows ?? []).map(async (row) => ({
    ...row,
    trophy_image_url: await resolveImage(row.trophy_image_path, imageCache),
  })));
}

export async function revertTrophyWarsEvolution(upgradeRequestId: string): Promise<{
  status: 'reverted';
  already_applied: boolean;
  trophy_id?: string;
  trophy_name?: string;
  source_form?: 'normal' | 'monochrome' | 'invaluable';
  coins_refunded?: number;
  coins_remaining?: number;
}> {
  return rpc('bf_trophy_wars_evolution_revert', { p_upgrade_request_id: upgradeRequestId });
}

export async function submitTrophyWarsEvolutionRemake(
  upgradeRequestId: string,
  reason: TrophyWarsEvolutionRemakeReason,
): Promise<{ id: string; status: 'pending' | 'in_progress'; already_open: boolean }> {
  return rpc('bf_trophy_wars_evolution_remake_submit', {
    p_upgrade_request_id: upgradeRequestId,
    p_reason: reason,
  });
}

export async function loadAdminTrophyWarsEvolutionRemakes(): Promise<AdminTrophyWarsEvolutionRemake[]> {
  const rows = await rpc<Omit<AdminTrophyWarsEvolutionRemake, 'trophy_image_url'>[]>(
    'bf_admin_trophy_wars_evolution_remake_requests',
  );
  const imageCache = new Map<string, Promise<string>>();
  return Promise.all((rows ?? []).map(async (row) => ({
    ...row,
    trophy_image_url: await resolveImage(row.trophy_image_path, imageCache),
  })));
}

export async function reviewAdminTrophyWarsEvolutionRemake(
  requestId: string,
  action: 'start' | 'decline',
  note?: string,
): Promise<{ id: string; status: 'in_progress' | 'declined'; admin_note: string | null }> {
  return rpc('bf_admin_trophy_wars_evolution_remake_review', {
    p_request_id: requestId,
    p_action: action,
    p_note: note ?? null,
  });
}

export async function completeAdminTrophyWarsEvolutionRemake(
  requestId: string,
  imagePath: string,
  note?: string,
): Promise<{ id: string; status: 'completed'; trophy_id?: string; image_path?: string; already_applied?: boolean }> {
  return rpc('bf_admin_trophy_wars_evolution_remake_complete', {
    p_request_id: requestId,
    p_image_path: imagePath,
    p_note: note ?? null,
  });
}

export async function loadTrophyWarsState(): Promise<TrophyWarsSnapshot> {
  const raw = await rpc<TrophyWarsRawSnapshot>('bf_trophy_wars_state');
  const imageCache = new Map<string, Promise<string>>();
  const owned_trophies = await Promise.all((raw.owned_trophies ?? []).map(async (trophy) => ({
    ...trophy,
    image_url: await resolveImage(trophy.image_path, imageCache),
  })));
  let match = raw.match;
  if (match) {
    const pieces = await Promise.all(match.state.pieces.map(async (piece) => ({
      ...piece,
      image_url: await resolveImage(piece.image_path, imageCache),
    })));
    const forest_bear = match.state.forest_bear
      ? {
        ...match.state.forest_bear,
        image_url: await resolveImage(match.state.forest_bear.image_path, imageCache),
      }
      : match.state.forest_bear;
    match = { ...match, state: { ...match.state, pieces, forest_bear } };
  }
  return { ...raw, owned_trophies, match };
}

export async function requestTrophyWarsUpgrade(input: TrophyWarsUpgradeInput): Promise<TrophyWarsUpgradeResult> {
  const db = requireDb();
  const { data, error } = await db.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in to evolve a Trophy Wars trophy.');
  const response = await fetch('/api/beast/trophy-wars/upgrade', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(150_000),
  });
  const payload = await response.json().catch(() => ({})) as TrophyWarsUpgradeResult & { error?: string };
  if (!response.ok) throw new Error(payload.error || 'Could not finish the trophy evolution. Your original trophy is safe; you can retry.');
  return payload;
}

export async function cancelTrophyWarsUpgrade(requestId: string): Promise<boolean> {
  return rpc<boolean>('bf_trophy_wars_upgrade_cancel', { p_request_id: requestId });
}

export async function createTrophyWarsMatch(
  requestId: string,
  roster: TrophyWarsRosterItem[],
  coOp = false,
): Promise<TrophyWarsMatch> {
  const result = await rpc<TrophyWarsMatch>('bf_trophy_wars_create', {
    p_request_id: requestId,
    p_roster: roster,
    p_co_op: coOp,
  });
  const imageCache = new Map<string, Promise<string>>();
  const pieces = await Promise.all(result.state.pieces.map(async (piece) => ({
    ...piece,
    image_url: await resolveImage(piece.image_path, imageCache),
  })));
  const forest_bear = result.state.forest_bear
    ? {
      ...result.state.forest_bear,
      image_url: await resolveImage(result.state.forest_bear.image_path, imageCache),
    }
    : result.state.forest_bear;
  return { ...result, state: { ...result.state, pieces, forest_bear } };
}

export async function performTrophyWarsAction(
  matchId: string,
  requestId: string,
  action: 'move' | 'attack' | 'end_turn' | 'forfeit' | 'tick',
  payload: Record<string, unknown> = {},
  coOp = false,
): Promise<{ id: string; status: 'active' | 'completed'; state: TrophyWarsMatch['state']; payout: TrophyWarsPayout | null }> {
  const result = await rpc<{
    id: string;
    status: 'active' | 'completed';
    state: TrophyWarsMatch['state'];
    payout: TrophyWarsPayout | null;
  }>(coOp ? 'bf_trophy_wars_coop_action' : 'bf_trophy_wars_action', {
    p_match_id: matchId,
    p_request_id: requestId,
    p_action: action,
    p_payload: payload,
  });
  const imageCache = new Map<string, Promise<string>>();
  const pieces = await Promise.all(result.state.pieces.map(async (piece) => ({
    ...piece,
    image_url: await resolveImage(piece.image_path, imageCache),
  })));
  const forest_bear = result.state.forest_bear
    ? {
      ...result.state.forest_bear,
      image_url: await resolveImage(result.state.forest_bear.image_path, imageCache),
    }
    : result.state.forest_bear;
  return { ...result, state: { ...result.state, pieces, forest_bear } };
}

export async function inviteTrophyWarsFriend(matchId: string, friendId: string) {
  return rpc<{ id: string; sent: boolean; already_sent: boolean }>('bf_trophy_wars_invite', {
    p_match_id: matchId,
    p_friend_id: friendId,
  });
}

export async function createTrophyWarsCoopLobby(
  requestId: string,
  mode: TrophyWarsCoopMode,
  roster: TrophyWarsRosterItem[],
): Promise<TrophyWarsCoopLobby> {
  const result = await rpc<TrophyWarsCoopLobby>('bf_trophy_wars_coop_lobby_create', {
    p_request_id: requestId,
    p_mode: mode,
    p_roster: roster,
  });
  return result;
}

export async function getTrophyWarsCoopLobby(lobbyId: string): Promise<TrophyWarsCoopLobby> {
  return rpc<TrophyWarsCoopLobby>('bf_trophy_wars_coop_lobby_state', { p_lobby_id: lobbyId });
}

export async function getCurrentTrophyWarsCoopLobby(): Promise<TrophyWarsCoopLobby | null> {
  return rpc<TrophyWarsCoopLobby | null>('bf_trophy_wars_coop_lobby_current');
}

export async function inviteTrophyWarsCoopFriend(lobbyId: string, friendId: string) {
  return rpc<{ id: string; sent: boolean; already_sent: boolean }>('bf_trophy_wars_coop_lobby_invite', {
    p_lobby_id: lobbyId,
    p_friend_id: friendId,
  });
}

export async function joinTrophyWarsCoopLobby(
  lobbyId: string,
  requestId: string,
  roster: TrophyWarsRosterItem[],
): Promise<TrophyWarsCoopLobby> {
  return rpc<TrophyWarsCoopLobby>('bf_trophy_wars_coop_lobby_join', {
    p_lobby_id: lobbyId,
    p_request_id: requestId,
    p_roster: roster,
  });
}

export async function updateTrophyWarsCoopSelection(
  lobbyId: string,
  roster: Array<TrophyWarsRosterItem | null>,
  confirm = false,
): Promise<TrophyWarsCoopLobby> {
  return rpc<TrophyWarsCoopLobby>('bf_trophy_wars_coop_lobby_update_selection', {
    p_lobby_id: lobbyId,
    p_roster: roster,
    p_confirm: confirm,
  });
}

export async function cancelTrophyWarsCoopLobby(lobbyId: string): Promise<TrophyWarsCoopLobby> {
  return rpc<TrophyWarsCoopLobby>('bf_trophy_wars_coop_lobby_cancel', { p_lobby_id: lobbyId });
}

export async function joinTrophyWarsMatch(matchId: string): Promise<TrophyWarsMatch> {
  const result = await rpc<TrophyWarsMatch>('bf_trophy_wars_join', { p_match_id: matchId });
  const imageCache = new Map<string, Promise<string>>();
  const pieces = await Promise.all(result.state.pieces.map(async (piece) => ({
    ...piece,
    image_url: await resolveImage(piece.image_path, imageCache),
  })));
  const forest_bear = result.state.forest_bear
    ? {
      ...result.state.forest_bear,
      image_url: await resolveImage(result.state.forest_bear.image_path, imageCache),
    }
    : result.state.forest_bear;
  return { ...result, state: { ...result.state, pieces, forest_bear } };
}

export async function saveTrophyWarsTeam(
  slot: number,
  name: string,
  roster: TrophyWarsRosterItem[],
): Promise<TrophyWarsTeamPreset> {
  return rpc<TrophyWarsTeamPreset>('bf_trophy_wars_team_save', {
    p_slot: slot,
    p_name: name,
    p_roster: roster,
  });
}
