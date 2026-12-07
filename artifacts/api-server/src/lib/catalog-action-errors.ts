const CARE_LEVEL_CLAIM_UNAVAILABLE =
  'The Care Den level claim could not be confirmed. Your Pet XP and progress are safe; retrying uses the same request. If it already completed, it will not award the same level twice.';
const CARE_LEVEL_CLAIM_DATABASE_ERROR =
  'The Care Den level claim hit a database error and did not complete. Your Pet XP and progress are safe. Do not keep retrying until this issue is fixed.';
const SAVED_OPENING_UNAVAILABLE =
  'The catalog service is temporarily unavailable. Your saved opening can be resumed safely.';

const PACK_OPENING_RPCS = new Set(['bf_open_crate_inventory', 'bf_open_crate_inventory_item']);

export function catalogActionUnavailableMessage(rpc?: string, code?: string) {
  if (rpc === 'bf_care_claim_levels' && code === '42702') return CARE_LEVEL_CLAIM_DATABASE_ERROR;
  if (rpc === 'bf_care_claim_levels') return CARE_LEVEL_CLAIM_UNAVAILABLE;
  if (rpc && PACK_OPENING_RPCS.has(rpc)) return SAVED_OPENING_UNAVAILABLE;
  return 'The catalog service is temporarily unavailable. Please retry this action.';
}
