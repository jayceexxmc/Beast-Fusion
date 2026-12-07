type HumanRewardReceipt = {
  human_match_multiplier?: number | null;
  weekend_multiplier?: number | null;
  human_match_coin_bonus?: number | null;
};

export function HumanMatchBonusNote({ testId = 'notice-human-match-bonus' }: { testId?: string }) {
  return (
    <div className="notice" data-testid={testId}>
      Finish with another real player for +250 coins on a win or +100 on a loss or draw.
      Forfeits earn no finish bonus. This flat bonus is not multiplied by stakes or Double Weekend.
      Account XP stays 2×, or 4× during Double Weekend. Solo and bot-only matches do not qualify.
    </div>
  );
}

export function HumanRewardMultiplierDisclosure({
  receipt,
  testId = 'text-human-reward-multipliers',
}: {
  receipt: HumanRewardReceipt;
  testId?: string;
}) {
  const humanMultiplier = receipt.human_match_multiplier ?? 1;
  const weekendMultiplier = receipt.weekend_multiplier ?? 1;
  if (receipt.human_match_coin_bonus != null) {
    const bonus = receipt.human_match_coin_bonus;
    if (!bonus && humanMultiplier === 1 && weekendMultiplier === 1) return null;
    return (
      <p className="row-sub" data-testid={testId}>
        {bonus > 0 ? `Includes +${bonus} coins for finishing a real-player match. ` : ''}
        {weekendMultiplier > 1 ? `Normal coin rewards: ${weekendMultiplier}× Double Weekend / Supporter bonus. ` : ''}
        Account XP: {humanMultiplier * weekendMultiplier}×.
        {bonus > 0 ? ' The finish bonus is fixed and is not multiplied.' : ''}
      </p>
    );
  }
  const factors = [
    humanMultiplier > 1 ? `${humanMultiplier}× real-player match` : null,
    weekendMultiplier > 1 ? `${weekendMultiplier}× Double Weekend` : null,
  ].filter((factor): factor is string => factor !== null);

  if (!factors.length) return null;

  return (
    <p className="row-sub" data-testid={testId}>
      Positive coin and Account XP rewards: {factors.join(' · ')} · {humanMultiplier * weekendMultiplier}× combined.
    </p>
  );
}
