import { requireDb } from './beast-db';
import type { ConnectFourDifficulty as EngineConnectFourDifficulty, MiniState as FullMiniState } from '@workspace/game-engines';

export type MiniGame = FullMiniState['game'];
export type ConnectFourDifficulty = EngineConnectFourDifficulty;
export type MiniCard = { id: string; name: string; element: string; shared_image_path: string | null; art_seed: number; rank: number; label: string; suit?: string; color?: string; value?: string };
export type MiniSeat = { coin_shield_opt_in?: boolean; coin_shields_selected?: number; seat: number; user_id: string | null; username: string; is_bot: boolean; ready: boolean; bet: number | null; connected?: boolean; forfeited?: boolean; level: number | null; team: number | null; coin_multiplier?: CoinMultiplier; avatar_url?: string | null; avatar_border?: string | null; avatar_hat?: string | null };
export type MiniPlayer = { seat: number; name: string; is_bot: boolean; count: number; cards?: MiniCard[]; total?: number; status?: 'playing' | 'stand' | 'bust'; flipped?: boolean; last_played?: { card: MiniCard; color: string; step: number } | null; last_action?: { action: 'hit' | 'stand' | 'pass'; step: number } | null };
export type MiniResult = { seat: number; outcome: 'win' | 'loss' | 'draw'; coins: number; bet: number; refund_reason?: 'lower_bust'; xp?: number; level_before?: number; level_after?: number; place?: number; hand_value?: number; team?: number; scored_coins?: number; base_win_coins?: number; hand_value_coins?: number; coin_multiplier?: CoinMultiplier; base_scored_coins?: number; card_play_coins?: number; coin_shield_used?: boolean; coin_shields_used?: number; coins_protected?: number; human_match_multiplier?: 1 | 2; weekend_multiplier?: 1 | 2; human_match_coin_bonus?: number | null };
export type MiniTeamSwitchRequest = { id: string; requester_id: string; requester_name: string; displaced_id: string; displaced_name: string; target_team: 0 | 1; expires_at: string };
export type MiniTeammateHand = { seat: number; cards: MiniCard[] };
export type MiniState = {
  game: MiniGame; step: number; current_seat: number | null; deadline: string; turn_seconds?: number; match_timer_enabled?: boolean; match_deadline?: string | null; players: MiniPlayer[]; self_hand: MiniCard[]; deck_count: number;
  discard?: MiniCard[]; active_color?: string; drawn_id?: string | null; war_reveal?: { seat: number; card: MiniCard }[]; war_pot?: number;
  dealer?: MiniCard[]; dealer_total?: number; revealing?: boolean; results?: MiniResult[]; message?: string;
  reveal_active?: boolean; reveal_until?: string; server_time?: string; results_pending?: boolean;
  dealer_next_reveal_at?: string; dealer_gutsy?: boolean;
  direction?: number;
  turn_event?: { step: number; actor: number; skipped_seat: number | null; reason: 'skip' | 'draw2' | 'draw4' | 'reverse' | null; next_seat: number | null };
  connect_four_difficulty?: ConnectFourDifficulty;
  connect_four?: FullMiniState['connect_four'];
  chess_position?: FullMiniState['chess_position'];
  checkers_position?: FullMiniState['checkers_position'];
};
export type PublicRoomState = {
  room: { id: string; game: MiniGame; code: string; invite_token: string; host_id: string; status: 'waiting' | 'preparing' | 'active' | 'completed' | 'closed'; capacity: number; created_at: string; mode: 'solo' | 'teams'; reward_version: number; kind: 'private' | 'public' | 'quick'; fill_at: string | null; connect_four_difficulty?: ConnectFourDifficulty; connect_four_player_first?: boolean; youknow_match_timer_enabled?: boolean };
  seats: MiniSeat[]; version: number; self_seat: number | null; state: MiniState | null; team_switch_request?: MiniTeamSwitchRequest | null; teammate_hand?: MiniTeammateHand;
};
export type PlayAction = 'flip' | 'play' | 'draw' | 'pass' | 'hit' | 'stand' | 'drop';
export type MiniColor = 'red' | 'yellow' | 'green' | 'blue';
export type MiniOfflineAction = {
  seat: number;
  step: number;
  action: PlayAction;
  card_id?: string;
  color?: string;
  call_one?: boolean;
  column?: number;
};
export type BoardRoomMove = { from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' } | { path: number[] };
export type MiniOfflinePrepared = PublicRoomState & {
  offline_state: FullMiniState;
  offline_session_id: string;
  offline_expires_at: string;
};

export class MiniError extends Error { constructor(msg: string, public status: number) { super(msg); } }
export type CurrentMiniRoom = { id: string; game: MiniGame; status: 'waiting' | 'preparing' | 'active' };

async function call<T = PublicRoomState>(action: string, init: { method: 'GET' | 'POST'; body?: unknown; query?: string }): Promise<T> {
  const { data } = await requireDb().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new MiniError('Your sign-in has expired. Sign in again.', 401);
  let res: Response;
  try {
    res = await fetch(`/api/beast/minigames/${action}${init.query ? `?${init.query}` : ''}`, {
      method: init.method, credentials: 'include',
      headers: { Authorization: `Bearer ${token}`, ...(init.method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      body: init.method === 'POST' ? JSON.stringify(init.body ?? {}) : undefined,
    });
  } catch { throw new MiniError('Could not reach the minigame service. Check your connection.', 0); }
  const body = await res.json().catch(() => null) as (PublicRoomState & { error?: string }) | null;
  if (res.status === 401) throw new MiniError('Please sign in again to continue.', 401);
  if (res.status === 409) throw new MiniError(body?.error || 'The table moved on. Reloading state.', 409);
  if (!res.ok) throw new MiniError(body?.error || `Minigame request failed (${res.status}).`, res.status);
  if (!body || (!body.room && !(action === 'current' && body.room === null))) throw new MiniError('The minigame service returned an unexpected response.', res.status);
  if (init.method === 'POST' && (CURRENT_ROOM_CHANGE_ACTIONS.has(action)
    || (action === 'play' && (body as PublicRoomState).room?.status === 'completed'))) {
    notifyCurrentRoomChanged();
  }
  return body as T;
}

/** Multipliers accepted for new YouKnow stakes. */
export type CoinMultiplierChoice = 1 | 2 | 5 | 10 | 30;
/** Saved values also include legacy stakes used by rooms created before the options changed. */
export type CoinMultiplier = CoinMultiplierChoice | 4 | 8;
export const MINIGAME_CURRENT_ROOM_CHANGE_KEY = 'bf-mini-current-room-change';
const CURRENT_ROOM_CHANGE_ACTIONS = new Set([
  'create', 'create_public', 'join', 'join_public', 'leave', 'quick_match',
  'start', 'start_with_bots',
]);

function notifyCurrentRoomChanged() {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(MINIGAME_CURRENT_ROOM_CHANGE_KEY, crypto.randomUUID()); }
  catch { /* The polling fallback still reconciles rooms when storage is unavailable. */ }
}

export const miniCreate = (
  game: MiniGame,
  capacity: 1 | 2 | 4,
  isPrivate = true,
  mode: 'solo' | 'teams' = 'solo',
  coin_multiplier: CoinMultiplierChoice = 1,
  connect_four_difficulty: ConnectFourDifficulty = 'normal',
  connect_four_player_first = true,
) => call('create', { method: 'POST', body: {
  game, private: isPrivate, capacity, mode, coin_multiplier,
  ...(game === 'connect_four' ? { connect_four_difficulty, connect_four_player_first } : {}),
} });
export const miniPublicCreate = (
  game: MiniGame,
  capacity: 2 | 4,
  mode: 'solo' | 'teams' = 'solo',
  coin_multiplier: CoinMultiplierChoice = 1,
  connect_four_difficulty: ConnectFourDifficulty = 'normal',
  connect_four_player_first = true,
  rematch_teammate_id?: string,
) => call('create_public', { method: 'POST', body: {
  game, capacity, mode, coin_multiplier,
  ...(game === 'youknow' && mode === 'teams' && rematch_teammate_id ? { rematch_teammate_id } : {}),
  ...(game === 'connect_four' ? { connect_four_difficulty, connect_four_player_first } : {}),
} });
export const miniPublicJoin = (room_id: string, bet = 10, coin_multiplier: CoinMultiplierChoice = 1) => call('join_public', { method: 'POST', body: { room_id, bet, coin_multiplier } });
export const miniChooseTeam = (room_id: string, team: 0 | 1) => call('choose_team', { method: 'POST', body: { room_id, team } });
export const miniTeamSwitchAction = (room_id: string, request_id: string, response: 'approve' | 'decline' | 'cancel') =>
  call('team_switch_action', { method: 'POST', body: { room_id, request_id, response } });
export const miniStartWithBots = (room_id: string) => call('start_with_bots', { method: 'POST', body: { room_id } });
export const miniCurrent = () => call<{ room: CurrentMiniRoom | null }>('current', { method: 'GET' });
export const miniJoin = (p: { code?: string; token?: string }, coin_multiplier: CoinMultiplierChoice = 1) => call('join', { method: 'POST', body: { ...p, coin_multiplier } });
export const miniSetStakes = (room_id: string, coin_multiplier: CoinMultiplierChoice) => call('set_stakes', { method: 'POST', body: { room_id, coin_multiplier } });
export const miniLeave = (room_id: string) => call('leave', { method: 'POST', body: { room_id } });
export const miniReady = (room_id: string, bet?: number, coinShieldsSelected = 0) => call('ready', { method: 'POST', body: {
  room_id, ...(bet != null ? { bet } : {}),
  coin_shields_selected: coinShieldsSelected,
  use_coin_shield: coinShieldsSelected > 0,
} });
export const miniUnready = (room_id: string) => call('unready', { method: 'POST', body: { room_id } });
export const miniFillBots = (room_id: string) => call('fill_bots', { method: 'POST', body: { room_id } });
export const miniStart = (room_id: string, youknow_match_timer_enabled = true) =>
  call('start', { method: 'POST', body: { room_id, youknow_match_timer_enabled } });
export const miniState = (room_id: string) => call('state', { method: 'GET', query: `room_id=${encodeURIComponent(room_id)}` });
export const miniOfflinePrepare = (room_id: string) =>
  call<MiniOfflinePrepared>('offline_prepare', { method: 'POST', body: { room_id } });
export const miniOfflineComplete = (room_id: string, session_id: string, request_id: string, actions: MiniOfflineAction[]) =>
  call('offline_complete', { method: 'POST', body: { room_id, session_id, request_id, actions } });
export const miniStateWithTeammateHand = (room_id: string) =>
  call<PublicRoomState & { teammate_hand: MiniTeammateHand }>('state', {
    method: 'GET', query: `room_id=${encodeURIComponent(room_id)}&include_teammate_hand=true`,
  });
export const miniPlay = (room_id: string, step: number, action: PlayAction, extra: { card_id?: string; color?: MiniColor; call_one?: boolean; column?: number } = {}) =>
  call('play', { method: 'POST', body: { room_id, request_id: crypto.randomUUID(), step, action, ...extra } });
export const miniBoardMove = (room_id: string, step: number, move: BoardRoomMove) =>
  call('play', { method: 'POST', body: { room_id, request_id: crypto.randomUUID(), step, action: 'board_move', move } });

export function subscribeRoom(roomId: string, onEvent: () => void) {
  const db = requireDb();
  const ch = db.channel(`bf-mini-${roomId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bf_mini_events', filter: `room_id=eq.${roomId}` }, () => onEvent())
    .subscribe();
  return () => { void db.removeChannel(ch); };
}

export const GAME_META: Record<MiniGame, { title: string; tag: string; seats: number[]; blurb: string }> = {
  war: { title: 'War', tag: 'Flip duel', seats: [2], blurb: 'Both flip at once. Higher rank takes the pile. Ties raise the pot. Capped at 200 rounds.' },
  youknow: { title: 'YouKnow', tag: 'Shed your hand', seats: [2, 4], blurb: 'Match colour or value, wilds anywhere. Call YouKnow before your last card or draw two.' },
  blackjack: { title: 'Blackjack', tag: 'Beat the house', seats: [2, 4], blurb: 'Everyone plays the shared dealer. Get closer to 21 without busting.' },
  connect_four: { title: 'Connect Four', tag: 'Solo + player rooms', seats: [2], blurb: 'Drop checkers into columns to connect four. Play a bot or challenge another player.' },
  chess: { title: 'Chess', tag: 'Player rooms', seats: [2], blurb: 'Invite someone to a private match or take an open public seat.' },
  checkers: { title: 'Checkers', tag: 'Player rooms', seats: [2], blurb: 'Play American Checkers with a friend or join a public match.' },
};
