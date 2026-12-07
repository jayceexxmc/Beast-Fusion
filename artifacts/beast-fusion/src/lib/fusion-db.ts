import { requireDb } from './beast-db';
import { retryFusionNetwork } from './fusion-network';
import { moderatePlayerText } from './profanity-check';

export { fusionRarityOdds } from './fusion-rarity';

export type FusionRecipeCheck = { exists: boolean; name: string | null; founder_username: string | null };
export type FusionDiscovery = { recorded: boolean; founder_username: string | null; discovered_at: string | null };
export type ComplexFusionAbilityOffer = {
  parent_card_id: string;
  parent_name: string;
  ability_id: string;
  ability_name: string;
  description: string;
  fixed: boolean;
  no_ability_choice?: boolean;
};

export async function fusionDiscovery(cardId: string): Promise<FusionDiscovery> {
  const { data, error } = await requireDb().rpc('bf_collection_fusion_discovery', { p_card: cardId });
  if (error) throw error;
  return data as FusionDiscovery;
}

export async function checkFusionRecipe(parents: string[]): Promise<FusionRecipeCheck> {
  return retryFusionNetwork(async () => {
    const { data, error } = await requireDb().rpc('bf_fusion_recipe_check', { p_parents: parents });
    if (error) throw error;
    return data as FusionRecipeCheck;
  });
}

export async function getComplexFusionAbilityOffers(
  requestId: string,
  parents: string[],
): Promise<ComplexFusionAbilityOffer[]> {
  const { data, error } = await requireDb().rpc('bf_complex_fusion_ability_options', {
    p_request: requestId,
    p_parent_cards: parents,
  });
  if (error) throw error;
  if (!Array.isArray(data) || data.some((offer) =>
    !offer || typeof offer !== 'object'
    || typeof offer.parent_card_id !== 'string'
    || typeof offer.parent_name !== 'string'
    || typeof offer.ability_id !== 'string'
    || typeof offer.ability_name !== 'string'
    || typeof offer.description !== 'string'
    || typeof offer.fixed !== 'boolean'
    || (offer.no_ability_choice !== undefined && typeof offer.no_ability_choice !== 'boolean')
  )) {
    throw new Error('The server returned invalid fusion ability choices.');
  }
  return data as ComplexFusionAbilityOffer[];
}

export type FusionCreateResult = {
  card: Record<string, unknown> & { fusion_bonus?: number | null };
  account_xp: number;
  coins_spent?: number;
};
export type FusionCreateInput = {
  name: string;
  element: string;
  secondaryElement: string | null;
  tertiaryElement?: string | null;
  mythicUpgrade?: boolean;
  power: number;
  parents: string[];
  imagePath: string | null;
  confirmedDuplicate: boolean;
  requestId: string;
  complexAbilityId?: string;
};
export async function createFusionCard(input: FusionCreateInput): Promise<FusionCreateResult> {
  await moderatePlayerText('fusion_name', input.name.trim());
  if (!input.complexAbilityId) throw new Error('Choose a Complex Mode ability before creating this fusion.');
  return retryFusionNetwork(async () => {
    const args = {
      p_request: input.requestId,
      p_name: input.name,
      p_element: input.element,
      p_secondary_element: input.secondaryElement,
      p_power: input.power,
      p_parent_cards: input.parents,
      p_image_path: input.imagePath,
      p_confirmed_duplicate: input.confirmedDuplicate,
      p_tertiary_element: input.tertiaryElement ?? null,
      p_mythic_upgrade: input.mythicUpgrade === true,
      p_complex_ability_id: input.complexAbilityId,
    };
    const response = await requireDb().rpc('bf_fusion_create_once_complex', args);
    if (response.error) throw response.error;
    return response.data as FusionCreateResult;
  });
}

export type RewardFusionRenameState = {
  eligible: boolean;
  available: boolean;
  name?: string;
};

export async function rewardFusionRenameState(cardId: string): Promise<RewardFusionRenameState> {
  const { data, error } = await requireDb().rpc('bf_reward_fusion_rename_state', { p_card_id: cardId });
  if (error) throw error;
  return data as RewardFusionRenameState;
}

export async function renameRewardFusion(cardId: string, name: string, requestId: string) {
  await moderatePlayerText('fusion_name', name.trim());
  const { data, error } = await requireDb().rpc('bf_reward_fusion_rename', {
    p_card_id: cardId,
    p_name: name,
    p_request_id: requestId,
  });
  if (error) throw error;
  return data as { card_id: string; name: string; already_applied: boolean; name_change_used: boolean };
}
