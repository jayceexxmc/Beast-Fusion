import { requireDb } from './beast-db';
import type { RaidPet } from './raid-db';

export type SoloRaidInjury = {
  den_id: string; kind: 'fatigued' | 'injured' | 'wounded'; food: number; recover_at: string;
};
export type SoloRaidPetChoice = {
  card_id: string;
  slot_number: number;
  pet: RaidPet;
  busy_room: boolean;
  busy_solo: boolean;
  care_injured_until: string | null;
  eligible: boolean;
  solo_injury: SoloRaidInjury | null;
  room_injury: SoloRaidInjury | null;
};
export type SoloRaidEnemy = {
  identity: string;
  variant_id?: string | null;
  name: string;
  image_path: string | null;
  element?: string | null;
  category?: string;
  hp: number;
};
export type SoloRaidVariantEnemy = {
  id: string;
  label: string;
  image_path: string | null;
  standalone_stats: { element: string; rarity: string; power: number } | null;
  owned: boolean;
};
export type SoloRaidVariantReward = { id: string; label: string; image_path: string | null; newly_owned: boolean };
export type SoloRaidReward = {
  coins: number;
  account_xp: number;
  pet_xp: number;
  claimed: boolean;
  claimed_at: string | null;
  receipt: (Record<string, unknown> & { variants?: SoloRaidVariantReward[] }) | null;
};
export type SoloRaidMember = {
  card_id: string | null;
  slot_number: number;
  pet: RaidPet;
  status: 'active' | 'completed' | 'withdrawn';
  damage: number;
  injury: Omit<SoloRaidInjury, 'den_id'> | null;
};
export type SoloRaidDen = {
  id: string;
  status: 'active' | 'defeated' | 'abandoned';
  enemy_count: number;
  enemy_level: number;
  enemies: SoloRaidEnemy[];
  max_hp: number;
  total_damage: number;
  coin_percent: number | null;
  created_at: string;
  last_tick_at?: string;
  next_tick_at?: string;
  completed_at: string | null;
  pets?: SoloRaidMember[];
  award: SoloRaidReward | null;
};
export type SoloRaidState = {
  active_den: SoloRaidDen | null;
  latest_critical?: { id: string; tick_at: string; damage: number; critical_hits: number } | null;
  pets: SoloRaidPetChoice[];
  den_variants?: SoloRaidVariantEnemy[];
  history: SoloRaidDen[];
  food: number;
  server_time: string;
};
export type SoloRaidTapResult = {
  den_id: string;
  status: 'active' | 'defeated';
  taps: number;
  damage: number;
  critical_hits?: number;
  damage_per_tap: number;
  total_damage: number;
  already_applied?: boolean;
};

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const soloRaidState = () => rpc<SoloRaidState>('bf_solo_raid_state');
export type SoloRaidAction = 'create' | 'claim' | 'abandon' | 'recover';
export const soloRaidAction = (action: SoloRaidAction, payload: Record<string, unknown>, request: string = crypto.randomUUID()) =>
  rpc<{ den_id: string; status?: string; food_spent?: number; reward?: SoloRaidReward }>(
    'bf_solo_raid_action',
    { p_action: action, p_payload: { ...payload, request_id: request } },
  );
export const soloRaidTap = (payload: { den_id: string; taps: number }, request: string = crypto.randomUUID()) =>
  rpc<SoloRaidTapResult>('bf_solo_raid_manual_tap', { p_payload: { ...payload, request_id: request } });
export const setSoloRaidPresence = (open: boolean, denId: string, sessionId: string) =>
  rpc<void>('bf_solo_raid_presence_set', { p_open: open, p_den_id: denId, p_session_id: sessionId });
