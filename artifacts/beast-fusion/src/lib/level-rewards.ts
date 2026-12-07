import { catalogMemoryRpc } from './catalog-memory-api';
import { requireDb, type CardRecord } from './beast-db';
export type LevelRarity = 'rare' | 'epic' | 'legendary' | 'mythical';
export type LevelMilestone = {
  level: number; kind: 'card' | 'voucher'; rarity: LevelRarity | 'uncommon' | null;
  status: 'locked' | 'pending' | 'awarded'; card: CardRecord | null;
  voucher_id: string | null; voucher_status: string | null; preferred_new: boolean | null;
  awarded_at: string | null;
};
export type AvatarLevelMilestone = {
  level: number; kind: 'avatar'; status: 'locked' | 'pending' | 'awarded';
  cosmetic_type: 'border' | 'hat' | null; cosmetic_key: string | null;
  cosmetic_name: string | null; awarded_at: string | null;
};
export type LevelRewardReceipt = LevelMilestone | AvatarLevelMilestone;
export type AvatarCosmeticInventory = { border_keys: string[]; hat_keys: string[] };
export type LevelRewardsState = {
  level: number; lifetime_xp: number; xp_in_level: number; xp_required: number; xp_to_next: number;
  per_level_coins: number; level_coin_step?: number; cycle: number; cycle_start: number; cycle_end: number;
  pending_count: number; awarded_total: number; milestones: LevelMilestone[];
  avatar_milestones: AvatarLevelMilestone[]; avatar_available_count: number;
  just_awarded: LevelRewardReceipt[];
  odds: Record<LevelRarity, { eligible_count: number; new_count: number; pool_count: number; per_card_percent: number; duplicate_fallback: boolean }>;
};
export async function levelRewardState(cycle?: number): Promise<LevelRewardsState> {
  const db = requireDb();
  const [{ data, error }, { data: avatar, error: avatarError }] = await Promise.all([
    db.rpc('bf_level_reward_state', { p_cycle: cycle ?? null }),
    db.rpc('bf_level_avatar_state', { p_cycle: cycle ?? null }),
  ]);
  if (error) throw new Error(error.message);
  if (avatarError) throw new Error(avatarError.message);
  const state = data as Omit<LevelRewardsState, 'avatar_milestones' | 'avatar_available_count' | 'just_awarded'>;
  const avatarState = avatar as { milestones: AvatarLevelMilestone[]; pending_count: number; awarded_total: number; available_count: number };
  return {
    ...state,
    avatar_milestones: avatarState.milestones,
    avatar_available_count: avatarState.available_count,
    pending_count: state.pending_count + avatarState.pending_count,
    awarded_total: state.awarded_total + avatarState.awarded_total,
    just_awarded: [],
  };
}

export async function awardedLevelRewardsForRange(from: number, to: number): Promise<LevelRewardReceipt[]> {
  if (to <= from) return [];
  const milestoneLevels = Array.from(
    { length: Math.max(0, Math.floor(to / 5) - Math.floor(from / 5)) },
    (_, index) => (Math.floor(from / 5) + index + 1) * 5,
  ).filter((level) => level > from && level <= to);
  if (!milestoneLevels.length) return [];

  const cycles = Array.from(new Set(milestoneLevels.map((level) => Math.floor((level - 1) / 50) + 1)));
  const states = await Promise.all(cycles.map((cycle) => levelRewardState(cycle)));
  const earnedLevels = new Set(milestoneLevels);
  return states.flatMap((state) => [...state.milestones, ...state.avatar_milestones])
    .filter((reward) => reward.status === 'awarded' && earnedLevels.has(reward.level));
}

export async function collectLevelRewards(): Promise<{ state: LevelRewardsState; just_awarded: LevelRewardReceipt[] }> {
  const db = requireDb();
  const [{ data: cards, error: cardsError }, { data: avatar, error: avatarError }] = await Promise.all([
    catalogMemoryRpc('bf_level_rewards_collect', {}),
    db.rpc('bf_level_avatar_rewards_collect'),
  ]);
  if (cardsError) throw new Error(cardsError.message);
  if (avatarError) throw new Error(avatarError.message);
  const cardReceipts = (cards as { just_awarded?: LevelMilestone[] }).just_awarded ?? [];
  const avatarReceipts = (avatar as { just_awarded?: AvatarLevelMilestone[] }).just_awarded ?? [];
  return { state: await levelRewardState(), just_awarded: [...cardReceipts, ...avatarReceipts] };
}
/** Startup stays cheap: no odds/catalog scan when there are no earned card rewards. */
export async function collectLevelRewardsOnLoad(): Promise<void> {
  const db = requireDb();
  const [{ error }, { error: avatarError }] = await Promise.all([
    catalogMemoryRpc('bf_level_rewards_collect', { p_summary: true }),
    db.rpc('bf_level_avatar_rewards_collect', { p_summary: true }),
  ]);
  if (error) throw new Error(error.message);
  if (avatarError) throw new Error(avatarError.message);
}
export async function loadAvatarCosmeticInventory(): Promise<AvatarCosmeticInventory> {
  const { data, error } = await requireDb().rpc('bf_avatar_cosmetics_state');
  if (error) throw new Error(error.message);
  return data as AvatarCosmeticInventory;
}
