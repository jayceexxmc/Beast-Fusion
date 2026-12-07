import { requireDb } from './beast-db';
import {
  isCustomCardGradingRarity,
  type CustomCardGradingRarity,
} from './card-grading-rarity';

export type CardGradingResult = {
  card_id: string;
  grade_copy_id: string;
  grade: number | null;
  status: 'pending' | 'complete';
  result_due_at: string | null;
  regrade: boolean;
  expedited: boolean;
  coins_spent: number;
  already_applied: boolean;
  rarity_changed: boolean;
  new_rarity: CustomCardGradingRarity | null;
};

export async function gradeOwnedCard(
  cardId: string,
  requestId: string,
  options: { regradeCopyId?: string; expedite?: boolean; newRarity?: CustomCardGradingRarity } = {},
): Promise<CardGradingResult> {
  const { data, error } = await requireDb().rpc('bf_card_grade_submit_with_rarity', {
    p_card: cardId,
    p_request: requestId,
    p_regrade_copy: options.regradeCopyId ?? null,
    p_expedite: options.expedite ?? false,
    p_new_rarity: options.newRarity ?? null,
  });
  if (error) throw error;
  if (!data || typeof data !== 'object') {
    throw new Error('The grading result could not be confirmed. Please retry.');
  }
  const result = data as Partial<CardGradingResult>;
  if (
    result.card_id !== cardId
    || typeof result.grade_copy_id !== 'string'
    || (result.status !== 'pending' && result.status !== 'complete')
    || (result.grade !== null && (typeof result.grade !== 'number' || !Number.isInteger(result.grade) || result.grade < 1 || result.grade > 10))
    || (result.status === 'complete' && result.grade === null)
    || (result.status === 'pending' && typeof result.result_due_at !== 'string')
    || typeof result.regrade !== 'boolean'
    || typeof result.expedited !== 'boolean'
    || !Number.isInteger(result.coins_spent)
    || typeof result.rarity_changed !== 'boolean'
    || (result.new_rarity !== null && !isCustomCardGradingRarity(result.new_rarity))
    || result.rarity_changed !== (result.new_rarity !== null)
  ) {
    throw new Error('The grading result was incomplete. Please retry.');
  }
  return result as CardGradingResult;
}
