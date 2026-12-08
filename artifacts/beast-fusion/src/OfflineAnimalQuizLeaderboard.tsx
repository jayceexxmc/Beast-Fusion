import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  OfflineDataProvider,
  OfflineWeeklyLeaderboardClaimReceipt,
} from './lib/data-providers/contracts';
import {
  advanceOfflineQuizWeeklyBoard,
  isOfflineQuizWeeklyBoard,
  markOfflineQuizBoardRewardClaimed,
  offlineEasternWeekStart,
  offlineQuizBoardReward,
  rankOfflineQuizBoard,
  recordOfflineQuizWeeklyScore,
  type OfflineQuizWeeklyBoard,
} from './lib/offline-weekly-leaderboard';

const BOARD_STATE_KEY = 'offline-animal-art-quiz-weekly-board';

type OfflineAnimalQuizLeaderboardProps = {
  provider: OfflineDataProvider;
  slotId: string;
  score: number;
  runWeekStart?: string;
  onProgress?: () => void;
};

function formatWeek(weekStart: string): string {
  const date = new Date(`${weekStart}T12:00:00Z`);
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'America/New_York',
  }).format(date);
}

function rewardLabel(reward: NonNullable<ReturnType<typeof offlineQuizBoardReward>>): string {
  const parts = [`${reward.coins.toLocaleString()} Coins`];
  if (reward.mythics) parts.push(`${reward.mythics} Mythical ${reward.mythics === 1 ? 'card' : 'cards'}`);
  if (reward.blessedCrates) parts.push(`${reward.blessedCrates} Blessed Crate`);
  if (reward.unownedCards) parts.push(`${reward.unownedCards} unowned animal`);
  return parts.join(' · ');
}

function claimedRewardLabel(receipt: OfflineWeeklyLeaderboardClaimReceipt): string {
  const parts = [`${receipt.coins.toLocaleString()} Coins`];
  if (receipt.mythicCards.length) parts.push(`${receipt.mythicCards.length} Mythical cards`);
  if (receipt.blessedCrates) parts.push(`${receipt.blessedCrates} Blessed Crate`);
  if (receipt.unownedCard) parts.push(receipt.unownedCard.card.name as string);
  return parts.join(' · ');
}

export function OfflineAnimalQuizLeaderboard({
  provider,
  slotId,
  score,
  runWeekStart,
  onProgress,
}: OfflineAnimalQuizLeaderboardProps) {
  const [board, setBoard] = useState<OfflineQuizWeeklyBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyWeek, setBusyWeek] = useState('');
  const [error, setError] = useState('');
  const boardRef = useRef<OfflineQuizWeeklyBoard | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const enqueueBoardUpdate = useCallback((
    update: (current: OfflineQuizWeeklyBoard) => OfflineQuizWeeklyBoard,
  ) => {
    const task = queueRef.current.then(async () => {
      const current = boardRef.current;
      if (!current) return;
      const next = update(current);
      if (next === current) return;
      await provider.saveGameState(slotId, BOARD_STATE_KEY, 1, next, 'automatic');
      boardRef.current = next;
      setBoard(next);
      setError('');
    });
    queueRef.current = task.catch((cause) => {
      setError(cause instanceof Error ? cause.message : 'The local weekly board could not be saved.');
    });
    return task;
  }, [provider, slotId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void (async () => {
      const saved = await provider.loadGameState(slotId, BOARD_STATE_KEY);
      if (saved !== null && !isOfflineQuizWeeklyBoard(saved)) {
        throw new Error('The saved local weekly board is damaged. Restore a save backup before continuing.');
      }
      const next = advanceOfflineQuizWeeklyBoard(
        saved as OfflineQuizWeeklyBoard | null,
        new Date(),
      );
      if (next !== saved) await provider.saveGameState(slotId, BOARD_STATE_KEY, 1, next, 'automatic');
      if (!active) return;
      boardRef.current = next;
      setBoard(next);
      setLoading(false);
    })().catch((cause) => {
      if (!active) return;
      setError(cause instanceof Error ? cause.message : 'The local weekly board could not be loaded.');
      setLoading(false);
    });
    return () => { active = false; };
  }, [provider, slotId]);

  useEffect(() => {
    if (!board) return;
    const timer = window.setInterval(() => {
      const nextNow = Date.now();
      setNowMs(nextNow);
      void enqueueBoardUpdate((current) => advanceOfflineQuizWeeklyBoard(current, new Date(nextNow)));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [board !== null, enqueueBoardUpdate]);

  useEffect(() => {
    if (!board || !runWeekStart || score < 1) return;
    void enqueueBoardUpdate((current) => {
      const advanced = advanceOfflineQuizWeeklyBoard(current, new Date());
      return recordOfflineQuizWeeklyScore(advanced, runWeekStart, score, new Date());
    });
  }, [board?.weekStart, enqueueBoardUpdate, runWeekStart, score]);

  const claim = async (weekStart: string, position: number, weekScore: number) => {
    if (busyWeek) return;
    setBusyWeek(weekStart);
    setError('');
    let receipt: OfflineWeeklyLeaderboardClaimReceipt | null = null;
    try {
      receipt = await provider.claimOfflineWeeklyLeaderboardReward({
        slotId,
        game: 'animalquiz',
        weekStart,
        position,
        score: weekScore,
      });
      await enqueueBoardUpdate((current) => markOfflineQuizBoardRewardClaimed(
        current,
        weekStart,
        receipt!,
      ));
      onProgress?.();
    } catch (cause) {
      setError(cause instanceof Error
        ? `${cause.message} The reward remains available to retry.`
        : 'The weekly reward could not be claimed. Retry safely.');
    } finally {
      setBusyWeek('');
    }
  };

  const ranked = board ? rankOfflineQuizBoard(board) : [];
  const localEntry = ranked.find((entry) => !entry.simulated);
  const projectedReward = localEntry && localEntry.score > 0
    ? offlineQuizBoardReward(localEntry.position, localEntry.score)
    : null;
  const claimableHistory = (board?.history ?? []).filter((entry) =>
    entry.score > 0 && entry.position !== null && entry.settledAt !== null
    && Date.parse(entry.settledAt) <= nowMs,
  );

  return (
    <section className="offline-quiz-leaderboard" aria-labelledby="offline-quiz-leaderboard-title">
      <div className="offline-quiz-leaderboard-heading">
        <div>
          <p className="offline-eyebrow">Offline Android · simulated competitors</p>
          <h3 id="offline-quiz-leaderboard-title">Weekly Animal Art Quiz</h3>
        </div>
        {board && <span className="offline-quiz-week-label">Week of {formatWeek(board.weekStart)}</span>}
      </div>
      <p className="offline-quiz-leaderboard-description">
        100 simulated rivals improve through the week. Their standings never receive rewards; local prizes are available
        without a player-count gate.
      </p>

      {loading ? (
        <p className="offline-quiz-leaderboard-note" role="status">Loading the local standings…</p>
      ) : error && !board ? (
        <p className="offline-quiz-leaderboard-note" role="alert">{error}</p>
      ) : board ? (
        <>
          {localEntry && localEntry.score > 0 ? (
            <div className="offline-quiz-player-rank">
              <span>Your best this week</span>
              <strong>#{localEntry.position} · {localEntry.score} correct</strong>
              <span>Projected reward: {projectedReward ? rewardLabel(projectedReward) : 'No reward'}</span>
            </div>
          ) : (
            <p className="offline-quiz-leaderboard-note">Play a run to enter this week’s local standings.</p>
          )}

          <ol className="offline-quiz-leaderboard-list">
            {ranked.slice(0, 5).map((entry) => (
              <li key={entry.id} className={entry.simulated ? '' : 'is-player'}>
                <span className="offline-quiz-leaderboard-position">#{entry.position}</span>
                <span className="offline-quiz-leaderboard-name">{entry.simulated ? entry.name : 'You'}</span>
                <span className="offline-quiz-leaderboard-score">{entry.score}</span>
                <span className="offline-quiz-leaderboard-tag">{entry.simulated ? 'Simulated' : 'You'}</span>
              </li>
            ))}
          </ol>
          <details className="offline-quiz-leaderboard-all">
            <summary>View all 100 simulated competitors</summary>
            <ol className="offline-quiz-leaderboard-list">
              {ranked.filter((entry) => entry.simulated).slice(0, 100).map((entry) => (
                <li key={entry.id}>
                  <span className="offline-quiz-leaderboard-position">#{entry.position}</span>
                  <span className="offline-quiz-leaderboard-name">{entry.name}</span>
                  <span className="offline-quiz-leaderboard-score">{entry.score}</span>
                  <span className="offline-quiz-leaderboard-tag">Simulated</span>
                </li>
              ))}
            </ol>
          </details>

          {claimableHistory.length > 0 && (
            <div className="offline-quiz-weekly-claims">
              <h4>Past weekly rewards</h4>
              {claimableHistory.map((entry) => {
                const reward = entry.position === null ? null : offlineQuizBoardReward(entry.position, entry.score);
                return (
                  <div className="offline-quiz-weekly-claim" key={entry.weekStart}>
                    <div>
                      <strong>Week of {formatWeek(entry.weekStart)} · #{entry.position}</strong>
                      <span>
                        {entry.claimed && entry.receipt
                          ? `Claimed: ${claimedRewardLabel(entry.receipt as OfflineWeeklyLeaderboardClaimReceipt)}`
                          : reward ? rewardLabel(reward) : 'No reward'}
                      </span>
                    </div>
                    {entry.claimed ? (
                      <span className="offline-quiz-claimed-label">Claimed</span>
                    ) : reward && (
                      <button
                        type="button"
                        onClick={() => void claim(entry.weekStart, entry.position!, entry.score)}
                        disabled={!!busyWeek}
                      >
                        {busyWeek === entry.weekStart ? 'Saving…' : 'Claim'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : null}
      {error && board && <p className="offline-quiz-leaderboard-error" role="alert">{error}</p>}
      <p className="offline-quiz-reward-rules">
        Rank 1 earns 20,000 Coins, 3 Mythical cards and a Blessed Crate; ranks 2–10 earn 19,000 down to 11,000 with
        the same cards and crate. Ranks 11–100 earn 10,000 Coins and one Mythical card. Any scored rank below 100 earns
        5,000 Coins and one unowned animal.
      </p>
      <span className="sr-only">Week begins {offlineEasternWeekStart(new Date(nowMs))} Eastern time.</span>
    </section>
  );
}
