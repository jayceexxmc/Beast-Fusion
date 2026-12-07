import { useCallback, useEffect, useState } from 'react';
import { Link } from 'wouter';
import { ArrowRight, ChevronDown, ChevronUp, Trophy as TrophyIcon, Users } from 'lucide-react';
import { loadCommunityGoals, type CommunityGoal } from '@/lib/community-goal-db';
import { SpecimenCard } from '@/components/specimen-card';
import './home-community-goal.css';

const amount = (value: number) => Number(value || 0).toLocaleString();

const metricLabels: Record<CommunityGoal['metric'], string> = {
  cards_collected: 'card copies collected',
  coins_gained: 'coins earned',
  coins_spent: 'coins spent',
  minigames_played: 'minigames played',
  battles_played: 'battles played',
  fusions_created: 'fusions made',
  crates_opened: 'crates opened',
};

function CommunityGoalCard({ goal }: { goal: CommunityGoal }) {
  const target = Math.max(1, Number(goal.target));
  const progress = Math.max(0, Number(goal.progress));
  const percent = Math.min(100, Math.round((progress / target) * 100));
  const rewardLabel = goal.reward_kind === 'variant' ? 'exclusive variant' : goal.reward_kind === 'trophy' ? 'exclusive trophy' : 'exclusive card';
  const opened = goal.reward_received && !goal.reward_claimed;

  return <section className="home-community-goal" aria-label={`Weekly community goal: ${goal.title}`} data-testid="home-community-goal">
    <div className="community-goal-top">
      <div className="community-goal-mark"><Users size={18} /></div>
      <div className="community-goal-heading">
        <div className="eyebrow">Weekly community goal</div>
        <h2>{goal.title}</h2>
        {goal.description && <p>{goal.description}</p>}
      </div>
    </div>
    <div className="community-goal-stats">
      <strong>{amount(progress)} <span>/ {amount(target)}</span></strong>
      <span>{metricLabels[goal.metric]} from everyone</span>
    </div>
    <div
      className="community-goal-track"
      role="progressbar"
      aria-label={`${goal.title} progress`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <span style={{ width: `${percent}%` }} />
    </div>
    <div className="community-goal-footer">
      <div className="community-goal-reward">
        <span>Reward: {rewardLabel} · {goal.reward_name}</span>
        {goal.reward_preview?.kind === 'trophy' ? <div className="community-goal-reward-trophy" data-testid="community-goal-trophy-preview">
          {goal.reward_preview.image_url
            ? <img src={goal.reward_preview.image_url} alt={`${goal.reward_name} trophy`} loading="lazy" data-testid="community-goal-trophy-image" />
            : <TrophyIcon size={42} aria-hidden="true" />}
        </div> : goal.reward_preview && <div className="community-goal-reward-card">
          <SpecimenCard
            item={goal.reward_preview}
            status="Exclusive community reward"
            eagerArtwork
            testId="card-community-goal-reward"
          />
        </div>}
      </div>
      <div className="community-goal-status">
        {goal.completed ? (
          goal.reward_claimed ? <span className="community-goal-complete">You claimed your reward.</span>
            : opened ? <Link href="/inbox" className="community-goal-link">Claim in Inbox <ArrowRight size={15} /></Link>
              : <span className="community-goal-complete">Goal complete · reward sent to players’ Inboxes</span>
        ) : <span>Every player contributes</span>}
      </div>
    </div>
  </section>;
}

export function HomeCommunityGoal() {
  const [goals, setGoals] = useState<CommunityGoal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [condensed, setCondensed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('bf:weekly-community-goals:condensed') === 'true';
    } catch {
      return false;
    }
  });

  const refresh = useCallback(async () => {
    try {
      setGoals(await loadCommunityGoals());
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The community goals could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const claimableGoals = goals.filter(goal => goal.reward_received && !goal.reward_claimed).length;
  const toggleCondensed = () => {
    const next = !condensed;
    setCondensed(next);
    try {
      window.localStorage.setItem('bf:weekly-community-goals:condensed', String(next));
    } catch {
      // Keep the in-memory choice when browser storage is unavailable.
    }
  };

  if (!goals.length && !error && !loading) return null;
  if (!goals.length && loading) return <section className="home-community-goal community-loading" aria-label="Weekly community goals"><div className="loading-shimmer" /></section>;

  if (!goals.length) return <section className="home-community-goal community-error" aria-label="Weekly community goals">
    <div><div className="eyebrow">Weekly community goals</div><p>{error || 'The goals are temporarily unavailable.'}</p></div>
    <button className="btn ghost" onClick={() => void refresh()}>Try again</button>
  </section>;

  return <section className="home-community-goals" aria-label="Weekly community goals" data-testid="home-community-goals">
    <header className="community-goals-section-header">
      <div className="community-goals-section-heading">
        <div className="eyebrow">Shared weekly challenge</div>
        <h2>Community goals</h2>
        <p>
          {goals.length} active goal{goals.length === 1 ? '' : 's'}
          {claimableGoals > 0 && ` · ${claimableGoals} reward${claimableGoals === 1 ? '' : 's'} ready in your Inbox`}
        </p>
      </div>
      <button type="button" className="community-goals-toggle"
        aria-expanded={!condensed} aria-controls="home-community-goals-content"
        onClick={toggleCondensed} data-testid="button-community-goals-toggle">
        {condensed ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
        {condensed ? 'Expand goals' : 'Condense goals'}
      </button>
    </header>
    <div className="community-goals-list" id="home-community-goals-content" hidden={condensed}>
      {goals.map(goal => <CommunityGoalCard key={goal.goal_id} goal={goal} />)}
    </div>
  </section>;
}
