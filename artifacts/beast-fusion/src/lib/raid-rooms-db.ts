import { requireDb, type ElementType } from './beast-db';
import type { RaidPet } from './raid-db';
import type { VariantCardStats } from './discovery-art-db';
import type { RoomRaidDifficulty, RoomRaidDifficultyId } from './room-raid-policy';
export { DEFAULT_ROOM_RAID_DIFFICULTY, ROOM_RAID_DIFFICULTIES, roomRaidProjectedHp, roomRaidRewardsForDifficulty, roomRaidRewardBonusSteps, roomRaidRewardPreview, roomRaidTemplatePreset } from './room-raid-policy';
export type { RoomRaidDifficulty, RoomRaidDifficultyId, RoomRaidDifficultyRewards } from './room-raid-policy';

export type RoomRaidCatalogCardReward = {
  id: string; identity: string; name: string; element: ElementType; power: number; rarity: string;
  image_path: string | null; exclusive: boolean;
};
export type RoomRaidRewards = {
  coins: number; cells: number; account_xp: number; pet_xp: number; pet_pills: number;
  raid_reward_bonus_percent?: number; raid_reward_multiplier?: number;
  reward_pet_level?: number; reward_participant_count?: number;
  human_match_multiplier?: 1 | 2; weekend_multiplier?: 1 | 2;
  human_match_coin_bonus?: number | null;
  cosmetic_key: string | null; cosmetic_keys?: string[]; cosmetics?: { key: string; name: string; kind: string }[];
  catalog_card_id?: string | null; catalog_card?: RoomRaidCatalogCardReward | null;
  catalog_card_claim?: { card_id: string; copies_added: number } | null;
};
export const raidCosmeticKeys = (reward: RoomRaidRewards) => [...new Set(reward.cosmetic_keys ?? (reward.cosmetic_key ? [reward.cosmetic_key] : []))];
export type RoomRaidOdds = { fatigued: number; injured: number; wounded: number };
export type RoomRaidTemplate = {
  id: string; name: string; base_hp: number; available: boolean;
  default_difficulty?: RoomRaidDifficultyId;
  difficulty?: RoomRaidDifficultyId; difficulty_base_hp?: number; hp_per_pet_level?: number;
  boss: { identity: string | null; name: string; image_path: string | null };
  boss_identity?: string | null; boss_name?: string | null;
  variant: { id: string; label: string; parent_identity: string | null; parent_name: string; image_path: string; standalone?: boolean; standalone_stats?: VariantCardStats | null };
  background_path: string | null; boosted_elements: ElementType[];
  injury_odds: RoomRaidOdds; rewards: RoomRaidRewards; created_at: string;
};
export type RoomRaid = {
  id: string; title: string; visibility: 'public' | 'private'; code: string | null;
  host_id: string | null; status: 'active' | 'defeated' | 'abandoned'; raid: RoomRaidTemplate;
  summoned?: boolean;
  max_hp: number; total_damage: number; participant_count: number;
  reward_participant_count?: number; total_pet_levels?: number; reward_preview?: RoomRaidRewards | null;
  created_at: string; completed_at: string | null; next_tick_at: string | null;
};
export type RoomRaidPet = RaidPet & { assigned_room: string | null };
export type RoomRaidMember = {
  user_id: string; username: string; pet: RaidPet; status: 'active' | 'resigned';
  reward_level_snapshot?: number; reward_preview?: RoomRaidRewards | null;
  damage: number; manual_taps: number; auto_taps: number; pending_taps: number;
  latest_critical?: { id: string; tick_at: string; damage: number; critical_hits: number } | null;
  injury: { kind: 'fatigued' | 'injured' | 'wounded'; food: number; recover_at: string } | null;
  eligible: boolean; claimed: boolean;
};
export type RoomRaidBoard = { templates: RoomRaidTemplate[]; summon_templates?: RoomRaidTemplate[]; public_rooms: RoomRaid[]; mine: RoomRaid[]; pets: RoomRaidPet[]; food: number; pet_pills: number; difficulties: RoomRaidDifficulty[]; server_time: string };
export type RoomRaidState = { room: RoomRaid; members: RoomRaidMember[]; me: RoomRaidMember | null; food: number; server_time: string };
export type RoomRaidConfig = {
  id?: string; request_id: string; name: string; base_hp: number; available: boolean;
  default_difficulty: RoomRaidDifficultyId;
  parent_identity: string | null; variant_label: string; variant_image_path: string;
  standalone_variant?: boolean;
  standalone_stats?: VariantCardStats;
  background_path: string | null; boosted_elements: ElementType[]; injury_odds: RoomRaidOdds; rewards: RoomRaidRewards;
};
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const roomRaidBoard = () => rpc<RoomRaidBoard>('bf_room_raid_board');
export const roomRaidState = (room: string) => rpc<RoomRaidState>('bf_room_raid_state', { p_room: room });
export const roomRaidAction = (action: 'create' | 'join' | 'resign' | 'recover' | 'claim', payload: Record<string, unknown>, request: string = crypto.randomUUID()) =>
  rpc<{ room_id: string; reward?: RoomRaidRewards; already_applied?: boolean }>('bf_room_raid_action', { p_action: action, p_payload: { ...payload, request_id: request } });
export const roomRaidTap = (room: string, count: number, request: string) =>
  rpc<{ accepted: number; pending_taps: number; server_time: string }>('bf_room_raid_tap', { p_room: room, p_count: count, p_request: request });
export const adminRoomRaidCatalog = () => rpc<{ templates: RoomRaidTemplate[]; cosmetics: { key: string; name: string; kind: string; exclusive?: boolean }[]; standalone_variants?: boolean; parentless_standalone_variants?: boolean; multiple_cosmetics?: boolean }>('bf_admin_room_raid_catalog');
export const adminRoomRaidSave = (payload: RoomRaidConfig) => rpc<{ id: string }>('bf_admin_room_raid_save', { p_payload: payload });
export const usePetPill = (cardId: string, request: string = crypto.randomUUID()) =>
  rpc<{ level: number; xp: number; pet_pills: number; already_applied?: boolean }>('bf_pet_pill_use', { p_card: cardId, p_request: request });
export class PetPillRejectedError extends Error {}
export async function usePetPills(cardId: string, quantity: number, request: string) {
  const { data, error } = await requireDb().rpc('bf_pet_pills_use', { p_card: cardId, p_quantity: quantity, p_request: request });
  if (error) {
    if (error.code === 'P0001' || error.code === 'PGRST202') throw new PetPillRejectedError(error.message);
    throw new Error(error.message);
  }
  return data as { level: number; xp: number; pet_pills: number; quantity: number; pills_used?: number; already_applied?: boolean };
}
