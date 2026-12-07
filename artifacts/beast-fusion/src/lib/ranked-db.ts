import { rankedRewardRpc } from './ranked-reward-api';
import { cardImageUrl, requireDb, SHARED_ART_PREFIX } from './beast-db';
import type { CrateOpening, CrateOffer } from './economy-db';
import type { VariantCardLookup } from './daily-spinner-db';
import { moderatePlayerTexts } from './profanity-check';
export type RankedEntry = {
  position: number; user_id: string; username: string; username_effect: string | null; wins: number;
  temporary_username_effect?: string | null; temporary_username_effect_until?: string | null;
};
export type RankedCustomRequest = { id: string; user_id: string; username?: string; month: string | null; period_kind?: 'month' | 'week'; source?: 'ranked' | 'paid' | 'level' | 'raffle' | 'coin_shop' | 'raid'; status: 'available' | 'pending' | 'approved' | 'rejected' | 'in_market'; name: string | null; description: string | null; power: number | null; element: string | null; rarity?: string | null; secondary_element?: string | null; tertiary_element?: string | null; crop_x?: number | null; crop_y?: number | null; image_path?: string | null; is_public?: boolean; complex_ability_id?: string | null; admin_note: string | null };
export type RankedState = {
  wins: number; league: 'Rookie' | 'Novice' | 'Pro' | 'Master' | 'Eternal';
  progress: number; next_reward_at: number; wins_to_reward: number; next_league: string | null;
  week_start: string; week_end: string; payout_at: string; leaderboard_updated_at?: string | null; leaderboard: RankedEntry[]; own_week_wins: number;
  registered_players?: number; weekly_reward_threshold?: number; weekly_rewards_active?: boolean;
  inventory: { mythic_plus: number; unique_crates: number; variant_tokens: number };
  mythic_plus_offer: CrateOffer;
  effects: { key: string; name: string; owned: boolean; equipped: boolean }[];
  custom_requests: RankedCustomRequest[];
  weekly_rewards: { from: number; to: number; coins: number; fusion_cells: number; mythic_plus: number; unique_crates: number }[];
};
export async function loadRanked(): Promise<RankedState> {
  const { data, error } = await requireDb().rpc('bf_ranked_state');
  if (error) throw new Error(error.message); return data as RankedState;
}
export async function loadMythicPlusPackCount(userId: string): Promise<number> {
  const { data, error } = await requireDb()
    .from('bf_ranked_inventory')
    .select('mythic_plus')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const count = Number(data?.mythic_plus ?? 0);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error('Your saved Mythic+ pack count could not be read.');
  }
  return count;
}
export async function loadCustomCardRewardExclusion(): Promise<boolean> {
  const { data, error } = await requireDb().rpc('bf_custom_card_reward_preference');
  if (error) throw new Error(error.message);
  return data === true;
}
export async function setCustomCardRewardExclusion(excluded: boolean): Promise<boolean> {
  const { data, error } = await requireDb().rpc('bf_set_custom_card_reward_preference', { p_excluded: excluded });
  if (error) throw new Error(error.message);
  return data === true;
}
export type CustomCardVisibility = { can_manage: boolean; is_public: boolean };
export async function loadCustomCardVisibility(cardId: string): Promise<CustomCardVisibility> {
  const { data, error } = await requireDb().rpc('bf_custom_card_visibility', { p_card_id: cardId });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object'
    || typeof (data as CustomCardVisibility).can_manage !== 'boolean'
    || typeof (data as CustomCardVisibility).is_public !== 'boolean') {
    throw new Error('The card visibility setting returned an invalid response.');
  }
  return data as CustomCardVisibility;
}
export async function setCustomCardVisibility(cardId: string, isPublic: boolean): Promise<boolean> {
  const { data, error } = await requireDb().rpc('bf_set_custom_card_visibility', {
    p_card_id: cardId,
    p_is_public: isPublic,
  });
  if (error) throw new Error(error.message);
  const nextVisibility = (data as { is_public?: unknown } | null)?.is_public;
  if (nextVisibility !== isPublic) throw new Error('The card visibility change could not be confirmed.');
  return nextVisibility;
}
export async function rankedAction(action: 'open_mythic_plus' | 'open_unique' | 'redeem_variant_token' | 'redeem_animated_variant' | 'set_effect' | 'submit_custom', payload: Record<string, unknown> = {}): Promise<{ state: RankedState; openings?: CrateOpening[]; reward?: { variant?: VariantCardLookup; variant_token?: boolean; fusion?: unknown; effect?: string } }> {
  if (action === 'submit_custom') {
    const items = [
      { kind: 'custom_card_name' as const, text: String(payload.name ?? '').trim() },
      { kind: 'custom_card_description' as const, text: String(payload.description ?? '').trim() },
    ];
    await moderatePlayerTexts(items.filter((item) => item.text.length > 0));
  }
  const { data, error } = await (['open_mythic_plus', 'open_unique', 'redeem_variant_token', 'redeem_animated_variant'].includes(action)
    ? rankedRewardRpc(action, payload)
    : requireDb().rpc('bf_ranked_action', { p_action: action, p_payload: { ...payload, request_id: crypto.randomUUID() } }));
  if (error) throw new Error(error.message); return data as Awaited<ReturnType<typeof rankedAction>>;
}
export async function loadRankedAdmin(): Promise<RankedCustomRequest[]> {
  const { data, error } = await requireDb().rpc('bf_ranked_admin_requests');
  if (error) throw new Error(error.message); return data;
}
export async function reviewRankedCustom(id: string, approve: boolean, note: string): Promise<void> {
  const { error } = await requireDb().rpc('bf_ranked_custom_review', { p_id: id, p_approve: approve, p_note: note });
  if (error) throw new Error(error.message);
}
export function rankedCustomArtUrl(path: string | null | undefined) {
  return path ? cardImageUrl(`${SHARED_ART_PREFIX}${path}`) : Promise.resolve(null);
}
