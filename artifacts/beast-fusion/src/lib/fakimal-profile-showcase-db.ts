import { requireDb } from './beast-db';

export type FakimalProfileShowcaseState = { card_ids: string[] };

function parseState(value: unknown): FakimalProfileShowcaseState {
  const result = value as Partial<FakimalProfileShowcaseState> | null;
  if (!result || !Array.isArray(result.card_ids) || result.card_ids.length > 5
    || result.card_ids.some(id => typeof id !== 'string')) {
    throw new Error('Your Fakimal showcase could not be confirmed. Please retry.');
  }
  return { card_ids: result.card_ids };
}

export async function loadFakimalProfileShowcase(): Promise<FakimalProfileShowcaseState> {
  const { data, error } = await requireDb().rpc('bf_profile_fakimal_showcase_state');
  if (error) throw new Error(error.message);
  return parseState(data);
}

export async function saveFakimalProfileShowcase(cardIds: string[]): Promise<FakimalProfileShowcaseState> {
  const { data, error } = await requireDb().rpc('bf_profile_fakimal_showcase_save', { p_card_ids: cardIds });
  if (error) throw new Error(error.message);
  return parseState(data);
}
