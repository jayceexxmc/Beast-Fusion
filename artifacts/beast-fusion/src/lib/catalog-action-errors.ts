const CARE_LEVEL_CLAIM_UNAVAILABLE =
  'The Care Den level claim could not be confirmed. Your Pet XP and progress are safe; retrying uses the same request. If it already completed, it will not award the same level twice.';
const SAVED_OPENING_UNAVAILABLE =
  'The catalog service is temporarily unavailable. Your saved opening can be resumed safely.';

const PACK_OPENING_RPCS = new Set(['bf_open_crate_inventory', 'bf_open_crate_inventory_item']);

export function catalogActionFallbackMessage(rpc: string) {
  if (rpc === 'bf_care_claim_levels') return CARE_LEVEL_CLAIM_UNAVAILABLE;
  if (PACK_OPENING_RPCS.has(rpc)) return SAVED_OPENING_UNAVAILABLE;
  return 'The catalog service is temporarily unavailable. Please retry this action.';
}
