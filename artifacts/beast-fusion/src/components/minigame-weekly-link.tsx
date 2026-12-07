import { ArrowRight, Trophy } from 'lucide-react';
import { Link } from 'wouter';
import { weeklyBoardInfo, weeklyBoardKey, weeklyBoardOptions, weeklyBoardHref, WEEKLY_MINIGAMES, type WeeklyMinigame } from '@/lib/minigame-weekly-db';
import '@/pages/youknow-leaderboard.css';

export function MinigameWeeklyLink({ game }: { game: WeeklyMinigame }) {
  const m = WEEKLY_MINIGAMES[game];
  const firstOption = weeklyBoardOptions(game)[0];
  const board = weeklyBoardInfo(weeklyBoardKey(game, firstOption?.value));
  return <Link href={weeklyBoardHref(game, firstOption?.value)} className="ykl-menu-link" data-testid={`link-weekly-${game}`}>
    <Trophy size={18} /><span className="row-main"><strong>{m.name} weekly leaderboard</strong><span>Top 100 by {m.metric.toLowerCase()}{board && board.key !== game ? ` on ${board.name}` : ''}. Rank 1 earns 20,000 coins + 3 Mythics.</span></span><ArrowRight size={15} />
  </Link>;
}
