import { requireDb, type ElementType, type Rarity } from './beast-db';
import type { VariantCardStats } from './discovery-art-db';

/** Raid projections intentionally omit private artwork, XP and Care Den state. */
export type RaidPet = {
  id: string; name: string; category: 'Animal' | 'Fusion'; level: number;
  elements: ElementType[]; image_path: string | null; rate: number;
  rarity?: Rarity; damage_multiplier?: number;
};
export type RaidParticipant = {
  user_id: string; username: string; joined_at: string; pet: RaidPet;
  damage: number; qualified: boolean; rank?: number;
};
export type RaidEvent = {
  id: string; starts_at: string; ends_at: string; status: 'draft' | 'published' | 'settled';
  boss: { name: string; identity: string; image_path: string | null };
  prize: {
    id: string; label: string; parent_identity: string | null; parent_name: string | null;
    image_path: string | null; standalone?: boolean; standalone_stats?: VariantCardStats | null;
  };
  boosted_element: ElementType | null; total_damage: number; last_tick_at: string;
  settled_at: string | null; syncing: boolean; reward_policy_version?: number;
};
export type RaidState = {
  event: RaidEvent | null; upcoming: { starts_at: string; ends_at: string } | null;
  server_time: string; next_tick_at: string | null; pets: RaidPet[];
  participants: RaidParticipant[]; total_participants: number; page: number; page_size: number;
  top: RaidParticipant[]; me: RaidParticipant | null;
  registered_players?: number; weekly_reward_threshold?: number; weekly_rewards_active?: boolean;
};
export type RaidConfig = {
  id?: string; request_id: string; week: string; boss_identity: string;
  boss_image_path?: string | null; prize_parent_identity: string | null; prize_standalone?: boolean;
  prize_standalone_stats?: VariantCardStats; prize_label: string;
  prize_image_path: string; boosted_element: ElementType | null; publish: boolean;
  unlock_locked?: boolean;
};
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const loadRaid = (eventId: string | null = null, page = 0) =>
  rpc<RaidState>('bf_raid_state', { p_event: eventId, p_page: page });
export const assignRaidPet = (eventId: string, cardId: string, requestId: string) =>
  rpc<{ ok: boolean }>('bf_raid_assign', { p_event: eventId, p_card: cardId, p_request: requestId });
export const adminRaidEvents = () => rpc<{ events: RaidEvent[] }>('bf_admin_raid_events');
export const saveRaidEvent = (payload: RaidConfig) =>
  rpc<{ id: string }>('bf_admin_raid_save', { p_payload: payload });
