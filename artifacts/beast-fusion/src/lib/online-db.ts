import type { CardCosmetics } from './cosmetics-db';
import { requireDb, type Challenge, type Deck, type Profile } from './beast-db';

export type OnlineMode = '1v1' | '2v2' | 'battle-royale';
export type OnlineDifficulty = 'easy' | 'normal' | 'hard';
export type OnlineCard = {
  slot: number; id: string; owner_id: string; name: string; element: string;
  power: number; category: string; image_path: string | null; shared_image_path?: string | null; crop_x: number; crop_y: number;
  secondary_element?: string | null; tertiary_element?: string | null; rarity?: string | null; species?: string | null; art_seed?: number | null;
  is_golden?: boolean | null; is_monochrome?: boolean | null;
  cosmetics?: CardCosmetics | null;
};
export type OnlineSeat = {
  seat: number; user_id: string | null; username: string; avatar_url: string | null;
  is_bot: boolean; bot_controlled: boolean; team: number; connected: boolean; submitted: boolean;
  forfeited?: boolean;
};
export type OnlineReveal = {
  point_multiplier?: number;
  turn: number; cards: (OnlineCard & { seat: number; automatic: boolean })[];
  points: number[]; scores: number[]; challenge: Challenge;
};
export type OnlineState = {
  server_time: string;
  worker_last_seen: string | null;
  room: {
    id: string; mode: OnlineMode; kind: 'private' | 'quick' | 'public'; status: 'waiting' | 'active' | 'completed' | 'closed';
    host_id: string; code: string; invite_token: string | null; difficulty: OnlineDifficulty; ranked: boolean;
    capacity: number; auto_fill: boolean; wait_seconds: number; turn_seconds: number;
    grace_seconds: number; fill_at: string; expires_at: string; schedule: Challenge[];
  };
  seats: OnlineSeat[];
  self: { seat: number; hand: OnlineCard[]; submitted: boolean; bot_controlled: boolean; forfeited?: boolean; draw_pile_count?: number | null; submitted_slot?: number | null };
  match: {
    id: string; turn: number; state: 'choosing' | 'revealing' | 'completed'; deadline: string;
    reveal_until: string | null; scores: number[]; last_reveal: OnlineReveal | null; winners: number[]; starting_hand_size?: number | null;
    turn_timed?: boolean;
  } | null;
  events: { id: number; message: string; created_at: string }[];
  reward: {
    xp: number;
    outcome: 'win' | 'loss' | 'draw';
    level_before: number;
    level_after: number;
    human_match_multiplier?: number;
    human_match_coin_bonus?: number | null;
    weekend_multiplier?: number;
  } | null;
};
export type OnlineHistoryEntry = {
  room_id: string; match_id: string; mode: OnlineMode; difficulty: OnlineDifficulty;
  created_at: string; completed_at: string; scores: number[]; xp: number; outcome: string;
};
export type OnlineProps = { profile: Profile | null; decks: Deck[]; cards?: import('./beast-db').CardRecord[]; refresh: () => void; notify: (text: string, tone?: 'error' | 'success') => void };

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw error;
  return data as T;
}
export function onlineAction(action: string, payload: Record<string, unknown> = {}) {
  return rpc<OnlineState | null>('bf_online_action', { p_action: action, p_payload: payload });
}
export function onlineState(roomId?: string) {
  return rpc<OnlineState | null>('bf_online_state', { p_room_id: roomId || null });
}
export function onlineForfeit(roomId: string) {
  return rpc<OnlineState>('bf_online_forfeit', { p_room_id: roomId });
}
export function onlineHistory() {
  return rpc<OnlineHistoryEntry[]>('bf_online_history');
}
export function watchOnline(roomId: string, changed: () => void, status: (state: string) => void) {
  const db = requireDb();
  const channel = db.channel(`beast-online-${roomId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bf_rooms', filter: `id=eq.${roomId}` }, changed)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bf_matches', filter: `room_id=eq.${roomId}` }, changed)
    .subscribe((value) => status(value));
  return () => { void db.removeChannel(channel); };
}
export const DEFAULT_ONLINE_SCHEDULE: Challenge[] = [
  { biome: 'Air', rank: 'Highest' }, { biome: 'Water', rank: 'Lowest' },
  { biome: 'Earth', rank: 'Highest' }, { biome: 'Air', rank: 'Lowest' },
  { biome: 'Earth', rank: 'Highest' }, { biome: 'Water', rank: 'Lowest' },
];
