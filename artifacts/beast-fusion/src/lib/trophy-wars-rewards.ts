import type { TrophyWarsPayout } from './trophy-wars-db';

export function trophyWarsRewardBreakdown(payout: TrophyWarsPayout) {
  const knockouts = Math.max(0, Math.trunc(payout.knockouts));
  const baseHits = Math.max(0, Math.trunc(payout.base_hits));
  const noRewardForfeit = payout.forfeited;
  const knockoutBonus = noRewardForfeit ? 0 : knockouts * 25;
  const baseHitBonus = noRewardForfeit ? 0 : baseHits * 50;

  return {
    won: payout.winner === 'south',
    knockouts,
    baseHits,
    noRewardForfeit,
    coins: {
      base: noRewardForfeit ? 0 : Math.max(0, payout.coins - knockoutBonus - baseHitBonus),
      knockouts: knockoutBonus,
      baseHits: baseHitBonus,
    },
    accountXp: {
      base: noRewardForfeit ? 0 : Math.max(0, payout.xp - knockoutBonus - baseHitBonus),
      knockouts: knockoutBonus,
      baseHits: baseHitBonus,
    },
  };
}
