import { requireDb } from './beast-db';

export type CustomAbilityRequestStatus = 'pending' | 'approved' | 'changes_requested' | 'declined';

export type CustomAbilityRequest = {
  id: string;
  user_id: string;
  username?: string;
  name: string;
  description: string;
  status: CustomAbilityRequestStatus;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
};

export type CustomCardAbilityState = {
  can_manage: boolean;
  complex_ability_id: string | null;
  change_used: boolean;
};

export async function loadMyComplexAbilityRequests(): Promise<CustomAbilityRequest[]> {
  const { data, error } = await requireDb().rpc('bf_my_complex_ability_requests');
  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) throw new Error('Ability requests returned an invalid response.');
  return data as CustomAbilityRequest[];
}

export async function submitComplexAbilityRequest(
  name: string,
  description: string,
  requestId: string | null = null,
): Promise<CustomAbilityRequest> {
  const { data, error } = await requireDb().rpc('bf_submit_complex_ability_request', {
    p_name: name,
    p_description: description,
    p_request_id: requestId,
  });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object' || typeof (data as CustomAbilityRequest).id !== 'string') {
    throw new Error('The ability request could not be confirmed.');
  }
  return data as CustomAbilityRequest;
}

export async function loadAdminComplexAbilityRequests(): Promise<CustomAbilityRequest[]> {
  const { data, error } = await requireDb().rpc('bf_admin_complex_ability_requests');
  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) throw new Error('The ability review queue returned an invalid response.');
  return data as CustomAbilityRequest[];
}

export async function reviewComplexAbilityRequest(
  id: string,
  decision: 'approved' | 'changes_requested' | 'declined',
  note: string,
): Promise<void> {
  const { error } = await requireDb().rpc('bf_review_complex_ability_request', {
    p_id: id,
    p_decision: decision,
    p_note: note,
  });
  if (error) throw new Error(error.message);
}

export async function loadCustomCardComplexAbilityState(cardId: string): Promise<CustomCardAbilityState> {
  const { data, error } = await requireDb().rpc('bf_custom_card_complex_ability_state', {
    p_card_id: cardId,
  });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object'
    || typeof (data as CustomCardAbilityState).can_manage !== 'boolean'
    || typeof (data as CustomCardAbilityState).change_used !== 'boolean') {
    throw new Error('The custom-card ability setting returned an invalid response.');
  }
  return data as CustomCardAbilityState;
}

export async function setCustomCardComplexAbility(cardId: string, abilityId: string): Promise<CustomCardAbilityState> {
  const { data, error } = await requireDb().rpc('bf_set_custom_card_complex_ability', {
    p_card_id: cardId,
    p_complex_ability_id: abilityId,
  });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object'
    || typeof (data as CustomCardAbilityState).can_manage !== 'boolean'
    || typeof (data as CustomCardAbilityState).change_used !== 'boolean'
    || (data as CustomCardAbilityState).complex_ability_id !== abilityId) {
    throw new Error('The custom-card ability change could not be confirmed.');
  }
  return data as CustomCardAbilityState;
}
