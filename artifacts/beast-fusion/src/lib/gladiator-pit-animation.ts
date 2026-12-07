export type GladiatorVisualFighter = {
  identity: string;
  win_chance_bps: number;
};

export const GLADIATOR_LUNGE_MS = 420;

function unitRandom(random: () => number) {
  const value = random();
  return Number.isFinite(value) ? Math.max(0, Math.min(0.999999, value)) : 0.5;
}

function winChance(winChanceBps: number) {
  return Math.max(0, Math.min(10_000, Number.isFinite(winChanceBps) ? winChanceBps : 5_000)) / 10_000;
}

/** Favor the stronger fighter while leaving even a very unlikely fighter a visual chance to attack. */
export function chooseGladiatorVisualAttacker(
  fighters: readonly GladiatorVisualFighter[],
  random: () => number = Math.random,
) {
  if (!fighters.length) return null;
  if (fighters.length === 1) return fighters[0]!;

  const firstWeight = 0.1 + 2 * winChance(fighters[0]!.win_chance_bps);
  const secondWeight = 0.1 + 2 * winChance(fighters[1]!.win_chance_bps);
  const roll = unitRandom(random) * (firstWeight + secondWeight);
  return roll < firstWeight ? fighters[0]! : fighters[1]!;
}

/** Favorites land short multi-hit bursts; underdogs are usually limited to one strike. */
export function gladiatorVisualAttackHits(winChanceBps: number, random: () => number = Math.random) {
  const chance = winChance(winChanceBps);
  const roll = unitRandom(random);
  if (chance >= 0.7) return 2 + Math.floor(roll * 2);
  if (chance >= 0.5) return roll < 0.65 ? 2 : 1;
  return roll < 0.08 ? 2 : 1;
}

/** The stronger fighter recovers faster, making it appear more active through the whole fight. */
export function gladiatorVisualRecoveryMs(winChanceBps: number, random: () => number = Math.random) {
  return Math.round(450 + (1 - winChance(winChanceBps)) * 1_900 + unitRandom(random) * 350);
}
