import { requireDb } from './beast-db';
import type { CrateOffer } from './economy-db';
import type { ExplorationRewardOdds, CareActivityOdds } from './care-db';

export type LevelRewardOdds = { kind: 'fusion_cell' | 'crate' | 'account_xp' | 'coins' | 'card'; chance: number; amount: number; fallback?: string };
export type RewardOdds = {
  generated_at: string; level_rewards: LevelRewardOdds[];
  free_crate: { available_types: number; conditional_percentage: number; note: string };
  crates: CrateOffer[];
  crate_food: { chance: number; min: number; max: number; each_amount_percentage: number };
  crate_fusion_cell: { chance: number; amount: number };
  crate_bonus_copy: { chance: number; amount: number; copy_cap: number };
  catalog: { size: number; per_animal_percentage: number; rarities: { rarity: string; count: number; percentage: number }[] };
  exploration: ExplorationRewardOdds[];
  exploration_duration: {
    min: number; max: number; each_duration_percentage: number;
    level_10_unlock?: number; level_10_max?: number; level_10_each_duration_percentage?: number;
    level_30_unlock?: number; level_30_max?: number; level_30_each_duration_percentage?: number;
    level_40_unlock?: number; level_40_min?: number; level_40_max?: number;
    level_50_unlock?: number; level_50_min?: number; level_50_max?: number;
    level_60_unlock?: number; level_60_min?: number; level_60_max?: number;
    level_70_unlock?: number; level_70_min?: number; level_70_max?: number;
    level_80_unlock?: number; level_80_min?: number; level_80_max?: number;
    level_90_unlock?: number; level_90_min?: number; level_90_max?: number;
    level_100_unlock?: number; level_100_min?: number; level_100_max?: number;
  };
  cosmetics: { count: number; per_style_conditional_percentage: number; kinds: { kind: string; count: number; conditional_percentage: number }[] };
  care_battle: { win_percentage: number; loss_percentage: number; win_card_xp: number; loss_card_xp: number };
  fusion_random_power: { min: number; max: number; each_value_percentage: number };
  crate_variant?: { chance: number; eligible_types: number; conditional_percentage: number; note: string };
  notes: string[];
  care_activities?: CareActivityOdds;
  completion_card?: { chance: number; no_card_chance: number; amount: number; eligible_cards: number;
    per_card_conditional_percentage: number | null; per_card_marginal_percentage: number | null; copy_cap: number; note: string;
    rarities: { rarity: string; count: number; conditional_percentage: number; marginal_percentage: number }[] };
};
export async function loadRewardOdds(): Promise<RewardOdds> {
  const { data, error } = await requireDb().rpc('bf_reward_odds');
  if (error) throw new Error(error.message);
  return data as RewardOdds;
}
