import { catalogMemoryRpc } from './catalog-memory-api';
import { requireDb, type CardRecord, type Rarity } from './beast-db';
import type { CosmeticItem } from './cosmetics-db';
import type { CrateOpening, CrateKey } from './economy-db';
import { moderatePlayerText } from './profanity-check';
import { retryCareClaimRpc } from './care-claim-retry';
import { careTreasureChance, CARE_ONE_OF_ONE_CHANCE } from './care-treasure-odds';

export type CareProgress = { level: number; xp: number; needed: number; ready: boolean; passive_per_hour: number };
export type ExplorationTier = 'short' | 'long' | 'deep'
  | 'level_40' | 'level_50' | 'level_60' | 'level_70' | 'level_80' | 'level_90' | 'level_100';
export type CareExploration = { id: string; minutes: number; required_taps: number; taps: number; ends_at: string; tier?: ExplorationTier };
export type CarePetSlot = {
  slot_number: number; card: CardRecord; progress: CareProgress; exploration: CareExploration | null;
  hunger?: number; injured_until?: string | null; injury_reason?: string | null; next_clean_at?: string | null;
};
export type CareActivityOdds = {
  cleaning: { cooldown_seconds: number; account_xp: number; animal_xp: number;
    coins: { chance: number; min: number; max: number }; fusion_cell: { chance: number; amount: number };
    extra_xp: { chance: number; account_xp: number; animal_xp: number } };
  breeding: { hours: number; food_min: number; food_max: number; food_cost_percentage: number; rarity_food_bonus?: Partial<Record<Rarity, number>>; max_total_food?: number; mythic_food_required?: number; mythic_duplicate_min?: number; mythic_duplicate_max?: number; legendary_food_required?: number; legendary_duplicate_min?: number; legendary_duplicate_max?: number;
    mythic_reward_rarity_odds?: Array<{ food_min: number; food_max: number; common: number; uncommon: number; rare: number; epic: number; legendary: number }>;
    guaranteed_duplicates: number; duplicate_per_food_percentage: number; variant_token_per_food_percentage: number;
    independent_rolls: boolean; animals_only: boolean };
};
export type CareBreeding = { id: string; card_id: string; card_name: string; food_required: number; is_golden?: boolean; created_at: string; started_at: string | null; ends_at: string | null };
export type ExplorationRewardOdds = {
  tier?: ExplorationTier;
  minutes: number;
  coins: { chance: number; min: number; max: number };
  food: { chance: number; min: number; max: number };
  xp_gain: { chance: number; min: number; max: number };
  card: { chance: number; amount: number };
  injury?: { chance: number; recovery_hours?: number; heal_food?: number };
  cosmetic: { chance: number; marginal_chance?: number; amount: number };
  treasure_chance?: number;
  one_of_one_chance?: number;
};
export type CareTreasureReward = {
  id: string;
  name: string;
  rarity: string;
  image_path: string;
  image_url?: string;
  sell_value: number;
  quantity: number;
  is_one_of_one: boolean;
};
export type CareState = {
  cleaning_cooldown_scope?: 'pet' | 'account'; activity_reward_bonus_percent?: number;
  food: number; fusion_cells: number; pet_pills?: number; server_time: string;
  exploration_rewards?: ExplorationRewardOdds | null;
  exploration_reward_tiers?: ExplorationRewardOdds[];
  exploration_duration_max?: number;
  level_reward_odds?: LevelRewardOddsRow[];
  pet_slot_count?: number; pet_slots?: CarePetSlot[];
  active: CardRecord | null; golden_cards?: CardRecord[]; progress: CareProgress | null;
  exploration: CareExploration | null; next_battle_at: string | null;
  next_clean_at: string | null; activity_odds: CareActivityOdds; breeding: CareBreeding | null; variant_tokens: number;
};
export type CarePlaypenResult = {
  session_active: boolean;
  session_id: string | null;
  card_id: string | null;
  seconds_awarded: number;
  coins: number;
  account_xp: number;
  pet_xp: number;
  total_active_seconds: number;
  seconds_until_cosmetic: number;
  cosmetic: CosmeticItem | null;
  daily_caps_reached?: { coins: boolean; account_xp: boolean; pet_xp: boolean };
  server_time: string;
};
export type CarePlaypenBallResult = {
  pet_xp: number;
  bonus_awarded: boolean;
  outcome: 'bonus' | 'no_bonus' | 'cooldown';
  cooldown_seconds: number;
  trophy_awarded: boolean;
  trophy: { id: string; name: string; image_path: string } | null;
  treasures: CareTreasureReward[];
};
export type CarePlaypenPetTapResult = {
  found: boolean;
  treasures: CareTreasureReward[];
  server_time: string;
};
export type CarePlaypenStat = 'strength' | 'luck' | 'beauty' | 'speed' | 'endurance';
export type CarePlaypenTraining = {
  card_id: string;
  level: number;
  earned_points: number;
  spent_points: number;
  available_points: number;
  training_gain_percent?: number;
  stats: Record<CarePlaypenStat, number>;
  event?: { stat: CarePlaypenStat; points_added: number };
};
export type CareDecathlonRacer = {
  id: string;
  name: string;
  is_bot: boolean;
  is_mine: boolean;
  card: CardRecord;
  primary_stat_points: number;
  luck_points: number;
  progress_pct: number;
  odds_pct: number;
  place: number | null;
  medals_awarded: number;
  pet_xp_awarded: number;
};
export type CareDecathlonEvent = {
  id: string;
  sport: string;
  primary_stat: Exclude<CarePlaypenStat, 'luck'>;
  status: 'running' | 'finished';
  starts_at: string;
  ends_at: string;
  finished_at: string | null;
  seconds_remaining: number;
  placement: number | null;
  medals_awarded: number;
  racers: CareDecathlonRacer[];
};
export type CareDecathlonState = {
  medal_balance: number;
  max_active_entries: number;
  active_entries: number;
  available_entries: number;
  event: CareDecathlonEvent | null;
  server_time: string;
};
export type LevelRewardKind = 'fusion_cell' | 'crate' | 'account_xp' | 'coins' | 'card';
export type LevelRewardOddsRow = { kind: LevelRewardKind; chance: number; amount: number; fallback?: string };
export type CareLevelReward = { kind: LevelRewardKind; cells?: number; coins?: number; account_xp?: number; card?: CardRecord | null; opening?: CrateOpening | null; crate_key?: CrateKey | null; level_before?: number; level_after?: number };
export type CareLevelRewardEntry = { level: number; reward: CareLevelReward };
export type CareEvent = { kind: string; message: string; reward?: CareLevelReward | null; level_rewards?: CareLevelRewardEntry[]; levels_claimed?: number; more_levels_ready?: boolean; account_xp?: number; card?: CardRecord | null; random_cards?: CardRecord[]; new_cards?: CardRecord[]; opening?: CrateOpening | null; crate_key?: CrateKey | null; level_before?: number; level_after?: number; roll?: number; xp_change?: number; coins?: number; food?: number; cells?: number; coin_shields?: number; new_card?: CardRecord | null; cosmetic?: CosmeticItem; treasures?: CareTreasureReward[]; duplicates?: number; variant_tokens?: number; injury_reason?: string; injured_until?: string; hunger_cost?: number };
export type CareResult = { state: CareState; event: CareEvent };
export type CareAction = 'select' | 'buy_slot' | 'assign_slot' | 'activate_slot' | 'remove_slot' | 'claim_slot_level'
  | 'feed' | 'feed_slot' | 'start_explore' | 'tap' | 'finish_explore' | 'battle' | 'heal' | 'claim_level' | 'clean' | 'prepare_breed' | 'start_breed' | 'claim_breed' | 'prepare_golden_breed' | 'start_golden_breed' | 'claim_golden_breed';
export { careFeedPreview, careFeedXp, careFoodToFull } from './care-feed-xp';
export type { CareFeedQuantity } from './care-feed-xp';

function normalizeCard(c: CardRecord | null | undefined): CardRecord | null {
  if (!c) return null;
  return c.shared_name && c.shared_name !== c.name ? { ...c, nickname: c.name, name: c.shared_name } : c;
}
function normalizeState(s: CareState): CareState {
  const normalizeTreasureOdds = (odds: ExplorationRewardOdds | null | undefined) => odds ? {
    ...odds,
    treasure_chance: careTreasureChance(odds.tier, odds.minutes),
    one_of_one_chance: CARE_ONE_OF_ONE_CHANCE,
  } : odds;
  return {
    ...s,
    exploration_rewards: normalizeTreasureOdds(s.exploration_rewards),
    exploration_reward_tiers: s.exploration_reward_tiers?.map(odds => normalizeTreasureOdds(odds)!),
    active: normalizeCard(s.active),
    pet_slots: s.pet_slots?.map((slot) => ({ ...slot, card: normalizeCard(slot.card)! })) ?? [],
    golden_cards: s.golden_cards?.map(normalizeCard).filter((card): card is CardRecord => card !== null) ?? [],
  };
}

export async function careState(): Promise<CareState> {
  const { data, error } = await requireDb().rpc('bf_care_state');
  if (error) throw error;
  return normalizeState(data as CareState);
}
const careStatePreloads = new Map<string, { promise: Promise<CareState>; expiresAt: number }>();
export function prefetchCareState(userId: string): Promise<CareState> {
  const existing = careStatePreloads.get(userId);
  if (existing && existing.expiresAt > Date.now()) return existing.promise;
  const entry = { promise: null as unknown as Promise<CareState>, expiresAt: Date.now() + 20_000 };
  entry.promise = careState().then((state) => {
    entry.expiresAt = Date.now() + 20_000;
    return state;
  }).catch((error) => {
    if (careStatePreloads.get(userId) === entry) careStatePreloads.delete(userId);
    throw error;
  });
  careStatePreloads.set(userId, entry);
  while (careStatePreloads.size > 4) {
    const oldestUserId = careStatePreloads.keys().next().value;
    if (!oldestUserId) break;
    careStatePreloads.delete(oldestUserId);
  }
  return entry.promise;
}
export async function careStateForPage(userId: string): Promise<CareState> {
  const preloaded = careStatePreloads.get(userId);
  careStatePreloads.delete(userId);
  if (preloaded && preloaded.expiresAt > Date.now()) return preloaded.promise;
  return careState();
}
export async function recordCareLevelPreloadActivity(): Promise<boolean> {
  const { data, error } = await requireDb().rpc('bf_record_care_level_preload_activity');
  if (error) throw error;
  return Boolean((data as { recorded?: boolean } | null)?.recorded);
}
/** Own companion rows only; cards never raised in the den begin at level one. */
export async function getCarePetLevels(userId: string): Promise<Record<string, number>> {
  const levels: Record<string, number> = {};
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await requireDb().from('bf_companions').select('card_id,level')
      .eq('user_id', userId).order('card_id').range(offset, offset + 999);
    if (error) throw error;
    for (const row of data ?? []) levels[row.card_id] = row.level;
    if (!data || data.length < 1000) return levels;
  }
}
export async function careAction(action: CareAction, payload: Record<string, unknown> = {}): Promise<CareResult> {
  const { data, error } = await catalogMemoryRpc('bf_care_action', { p_action: action, p_payload: { ...payload, request_id: payload.request_id ?? crypto.randomUUID() } });
  if (error) throw error;
  return normalizeCareResult(data as CareResult);
}
export async function carePlaypenAction(
  action: 'start' | 'heartbeat' | 'stop',
  sessionId: string,
  cardId?: string,
): Promise<CarePlaypenResult> {
  const payload: Record<string, string> = { session_id: sessionId };
  if (cardId) payload.card_id = cardId;
  const { data, error } = await requireDb().rpc('bf_care_playpen_action', { p_action: action, p_payload: payload });
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('The Playpen did not return session status.');
  return data as CarePlaypenResult;
}
export async function carePlaypenBallCatch(sessionId: string, requestId: string): Promise<CarePlaypenBallResult> {
  const { data, error } = await requireDb().rpc('bf_care_playpen_ball_catch', {
    p_payload: { session_id: sessionId, request_id: requestId },
  });
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('The Playpen did not return the ball-play result.');
  const result = data as CarePlaypenBallResult;
  return { ...result, treasures: normalizeTreasureRewards(result.treasures) };
}
export async function carePlaypenPetTap(sessionId: string, requestId: string): Promise<CarePlaypenPetTapResult> {
  const { data, error } = await requireDb().rpc('bf_care_playpen_pet_tap', {
    p_payload: { session_id: sessionId, request_id: requestId },
  });
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('The Playpen did not return the pet-play result.');
  const result = data as CarePlaypenPetTapResult;
  return { ...result, treasures: normalizeTreasureRewards(result.treasures) };
}
export async function carePlaypenTraining(
  action: 'state' | 'invest',
  cardId: string,
  stat?: CarePlaypenStat,
  requestId?: string,
): Promise<CarePlaypenTraining> {
  const payload: Record<string, string> = { card_id: cardId };
  if (stat) payload.stat = stat;
  if (requestId) payload.request_id = requestId;
  const { data, error } = await requireDb().rpc('bf_care_playpen_training', { p_action: action, p_payload: payload });
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('Playpen training did not return pet stats.');
  return data as CarePlaypenTraining;
}
export async function careDecathlon(
  action: 'state' | 'join',
  cardId: string,
): Promise<CareDecathlonState> {
  const { data, error } = await requireDb().rpc('bf_care_decathlon', {
    p_action: action,
    p_payload: { card_id: cardId },
  });
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('The Decathlon did not return race details.');
  return data as CareDecathlonState;
}
export async function careClaimLevels(action: 'claim_level' | 'claim_slot_level', payload: Record<string, unknown>): Promise<CareResult> {
  const requestPayload = { ...payload, request_id: payload.request_id ?? crypto.randomUUID() };
  const { data, error } = await retryCareClaimRpc(
    () => catalogMemoryRpc('bf_care_claim_levels', { p_action: action, p_payload: requestPayload }),
  );
  if (error) throw error;
  return normalizeCareResult(data as CareResult);
}
export async function setCarePagePresence(open: boolean, sessionId: string): Promise<void> {
  const { error } = await requireDb().rpc('bf_care_page_presence_set', { p_open: open, p_session_id: sessionId });
  if (error) throw error;
}
function normalizeCareResult(r: CareResult): CareResult {
  const normalizeReward = (reward?: CareLevelReward | null) => reward ? { ...reward, card: normalizeCard(reward.card) } : reward;
  return { state: normalizeState(r.state), event: {
    ...r.event,
    new_card: normalizeCard(r.event?.new_card),
    new_cards: r.event?.new_cards?.map(normalizeCard).filter((card): card is CardRecord => card !== null),
    card: normalizeCard(r.event?.card ?? r.event?.reward?.card),
    random_cards: r.event?.random_cards?.map(normalizeCard).filter((card): card is CardRecord => card !== null),
    reward: normalizeReward(r.event?.reward),
    level_rewards: r.event?.level_rewards?.map((entry) => ({ ...entry, reward: normalizeReward(entry.reward)! })),
    treasures: normalizeTreasureRewards(r.event?.treasures),
  } };
}
function normalizeTreasureRewards(treasures?: CareTreasureReward[] | null): CareTreasureReward[] {
  return (treasures ?? []).map(treasure => ({
    ...treasure,
    image_url: requireDb().storage.from('care-treasures').getPublicUrl(treasure.image_path).data.publicUrl,
  }));
}

export async function setCarePetNickname(cardId: string, nickname: string) {
  const cleanedNickname = nickname.trim();
  if (cleanedNickname) await moderatePlayerText('pet_nickname', cleanedNickname);
  const { data, error } = await requireDb().rpc('bf_care_pet_nickname', {
    p_card: cardId,
    p_nickname: cleanedNickname || null,
  });
  if (error) throw error;
  return ((data ?? {}) as { nickname?: string | null }).nickname ?? null;
}
