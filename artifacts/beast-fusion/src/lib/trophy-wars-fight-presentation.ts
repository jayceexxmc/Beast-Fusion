import type { TrophyWarsOutcome } from './trophy-wars-engine';

export function shouldShowMissEffect(
  outcome: TrophyWarsOutcome | undefined,
  damageTaken: number | undefined,
) {
  return outcome !== 'miss' || !(typeof damageTaken === 'number' && damageTaken > 0);
}

export function trophyFightHealthSlots(
  hp: number,
  maxHp: number,
  damageTaken = 0,
) {
  const safeMaxHp = Number.isFinite(maxHp) ? Math.max(1, Math.floor(maxHp)) : 1;
  const safeHp = Number.isFinite(hp) ? Math.max(0, Math.min(safeMaxHp, Math.floor(hp))) : 0;
  const damage = Number.isFinite(damageTaken) ? Math.max(0, Math.floor(damageTaken)) : 0;
  const previousHp = Math.min(safeMaxHp, safeHp + damage);

  return Array.from({ length: safeMaxHp }, (_, index) => ({
    isFull: index < safeHp,
    wasLostThisFight: index >= safeHp && index < previousHp,
  }));
}
