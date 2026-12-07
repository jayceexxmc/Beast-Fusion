export const MAX_COIN_SHIELDS_PER_MATCH = 200;
export const COIN_SHIELD_PROTECTION_PER_SHIELD = 1_000;

export function maximumCoinShieldsForWager(wager: number): number {
  if (!Number.isFinite(wager) || wager <= 0) return 0;
  return Math.min(MAX_COIN_SHIELDS_PER_MATCH, Math.ceil(Math.floor(wager) / COIN_SHIELD_PROTECTION_PER_SHIELD));
}

export function coinShieldProtectionLimit(shields: number): number {
  if (!Number.isFinite(shields) || shields <= 0) return 0;
  return Math.floor(Math.min(MAX_COIN_SHIELDS_PER_MATCH, shields)) * COIN_SHIELD_PROTECTION_PER_SHIELD;
}
