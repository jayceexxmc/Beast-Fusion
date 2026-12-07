import { Flame } from 'lucide-react';
import { useEconomy } from '@/components/economy-provider';
import type { CoinEvent } from '@/lib/economy-db';

export function ArenaFeatsGuide() {
  return <div className="notice arena-feats-guide" data-testid="arena-feats-guide">
    <strong>Match reward feats</strong>
    <div className="row-sub"><b>Dominator:</b> finish with 30 or more points. <b>Point Leader:</b> lead the turn’s points outright on at least 4 of 6 turns.</div>
    <div className="row-sub">Each feat doubles match Coins and Account XP. They stack for up to 4×; a win-streak bonus adds Coins separately.</div>
  </div>;
}

/** Account-wide Battle Arena win streak (casual/ranked, solo/online). */
export function BattleStreakChip() {
  const eco = useEconomy();
  const s = eco.state?.battle_streak;
  if (!eco.state) return null;
  const current = s?.current ?? 0;
  const next = s?.next_bonus ?? 5;
  return <div className="notice" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 12 }} data-testid="panel-battle-streak">
    <Flame size={16} />
    <strong data-testid="text-streak-current">Win streak: {current}</strong>
    <span className="row-sub" data-testid="text-streak-next">{s ? `Next win pays +${next} streak bonus coins.` : 'Updating your streak…'} Losses and draws reset it. Minigames do not count.</span>
  </div>;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export function arenaMatchBonusSummary(events: CoinEvent[]) {
  const match = events.find((e) => e.kind === 'match');
  if (!match) return '';
  const details = match.details ?? {};
  const legacyMultiplier = num(details.score_bonus_multiplier) ?? 1;
  const dominatorMultiplier = num(details.dominator_multiplier) ?? legacyMultiplier;
  const pointLeaderMultiplier = num(details.point_leader_multiplier) ?? 1;
  const pointLeaderTurns = num(details.point_leader_turns);
  const combinedMultiplier = num(details.match_bonus_multiplier) ?? legacyMultiplier;
  const humanMatchMultiplier = num(details.human_match_multiplier) ?? 1;
  const weekendMultiplier = num(details.weekend_reward_multiplier) ?? 1;
  const finishBonus = num(details.human_match_coin_bonus);
  if (finishBonus != null) {
    const parts: string[] = [];
    if (dominatorMultiplier > 1) parts.push(`Dominator ${dominatorMultiplier}×`);
    if (pointLeaderMultiplier > 1) parts.push(`Point Leader ${pointLeaderMultiplier}×`);
    if (weekendMultiplier > 1) parts.push(`${weekendMultiplier}× Double Weekend / Supporter bonus`);
    if (finishBonus > 0) parts.push(`+${finishBonus} real-player finish bonus (not multiplied)`);
    if (humanMatchMultiplier > 1) parts.push(`${humanMatchMultiplier}× real-player Account XP`);
    return parts.join(' · ');
  }
  const totalMultiplier = combinedMultiplier * humanMatchMultiplier * weekendMultiplier;
  const labels: string[] = [];
  if (dominatorMultiplier > 1) labels.push(`Dominator ${dominatorMultiplier}×`);
  if (pointLeaderMultiplier > 1) labels.push(`Point Leader ${pointLeaderMultiplier}×${pointLeaderTurns == null ? '' : ` (${pointLeaderTurns}/6 turn leads)`}`);
  if (humanMatchMultiplier > 1) labels.push(`${humanMatchMultiplier}× real-player match`);
  if (weekendMultiplier > 1) labels.push(`${weekendMultiplier}× Double Weekend`);
  if (!labels.length && combinedMultiplier > 1) labels.push(`${combinedMultiplier}× Duel match reward`);
  if (!labels.length) return '';
  if (labels.length > 1 && totalMultiplier > 1) labels.push(`combined ${totalMultiplier}×`);
  return `${labels.join(' · ')} · these multipliers also apply to XP`;
}
/** Reward breakdown from the match coin receipt; old receipts fall back to the plain total. */
export function MatchCoinBreakdown({ events }: { events: CoinEvent[] }) {
  const match = events.find((e) => e.kind === 'match');
  if (!match) return null;
  const bonus = num(match.details?.streak_bonus);
  const multiplierSummary = arenaMatchBonusSummary(events);
  const multiplierText = multiplierSummary ? ` · ${multiplierSummary}` : '';
  const amount = `${match.amount > 0 ? '+' : match.amount < 0 ? '−' : ''}${Math.abs(match.amount)}`;
  return <p className="row-sub" style={{ marginTop: 8 }} data-testid="text-coin-breakdown">
    {`Duel match reward: ${amount} Coins${bonus ? ` · includes +${bonus} win-streak bonus Coins` : ''}${multiplierText}.`}
  </p>;
}
