import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  OfflineDataProvider,
  OfflineWeeklyLeaderboardClaimReceipt,
} from './lib/data-providers/contracts';
import {
  advanceOfflineQuizWeeklyBoard,
  isOfflineQuizWeeklyBoard,
  offlineEasternWeekStart,
  offlineWeeklyGameBoardReward,
  rankOfflineQuizBoard,
  type OfflineQuizWeeklyBoard,
  type OfflineWeeklyBoardKey,
} from './lib/offline-weekly-leaderboard';

type Game = 'blackjack' | 'beast_peggle' | 'beastdoku' | 'chess' | 'checkers' | 'connect_four';
type Difficulty = 'easiest' | 'easy' | 'normal' | 'hard';

const GAME_LABEL: Record<Game, string> = {
  blackjack: 'Blackjack',
  beast_peggle: 'Beast Peggle',
  beastdoku: 'Beastdoku',
  chess: 'Chess',
  checkers: 'Checkers',
  connect_four: 'Connect Four',
};
const DIFFICULTY_LABEL: Record<'easy' | 'normal' | 'hard', string> = {
  easy: 'Easy',
  normal: 'Normal',
  hard: 'Hard',
};
const BEASTDOKU_DIFFICULTY_LABEL: Record<'easiest' | 'easy' | 'normal', string> = {
  easiest: 'Easy',
  easy: 'Normal',
  normal: 'Hard',
};

function difficultyLabel(game: Game, difficulty: Difficulty): string {
  if (game === 'beastdoku' && difficulty !== 'hard') {
    return BEASTDOKU_DIFFICULTY_LABEL[difficulty];
  }
  if (difficulty === 'easiest') return 'Easy';
  return DIFFICULTY_LABEL[difficulty as 'easy' | 'normal' | 'hard'];
}

function formatWeek(weekStart: string): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'America/New_York',
  }).format(new Date(`${weekStart}T12:00:00Z`));
}

function rewardLabel(reward: NonNullable<ReturnType<typeof offlineWeeklyGameBoardReward>>): string {
  const parts = [`${reward.coins.toLocaleString()} Coins`];
  if (reward.mythics) parts.push(`${reward.mythics} Mythical ${reward.mythics === 1 ? 'card' : 'cards'}`);
  if (reward.unownedCards) parts.push(`${reward.unownedCards} unowned animal`);
  return parts.join(' · ');
}

function claimedRewardLabel(receipt: OfflineWeeklyLeaderboardClaimReceipt): string {
  const parts = [`${receipt.coins.toLocaleString()} Coins`];
  if (receipt.mythicCards.length) parts.push(`${receipt.mythicCards.length} Mythical cards`);
  if (receipt.unownedCard) parts.push(receipt.unownedCard.card.name as string);
  return parts.join(' · ');
}

export function OfflineGameWeeklyLeaderboard({
  provider,
  slotId,
  game,
  difficulty,
  progressRevision,
  onProgress,
}: {
  provider: OfflineDataProvider;
  slotId: string;
  game: Game;
  difficulty?: Difficulty;
  progressRevision: number;
  onProgress: () => void;
}) {
  const boardKey = (difficulty ? `${game}_${difficulty}` : game) as OfflineWeeklyBoardKey;
  const stateKey = `offline-weekly-board:${boardKey}`;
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
      await provider.saveGameState(slotId, stateKey, 1, next, 'automatic');
      boardRef.current = next;
      setBoard(next);
      setError('');
    });
    queueRef.current = task.catch((cause) => {
      setError(cause instanceof Error ? cause.message : 'The local weekly standings could not be saved.');
    });
    return task;
  }, [provider, slotId, stateKey]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void (async () => {
      const saved = await provider.loadGameState(slotId, stateKey);
      if (saved !== null && (!isOfflineQuizWeeklyBoard(saved) || saved.boardKey !== boardKey)) {
        throw new Error('The saved local leaderboard is damaged. Restore a save backup before continuing.');
      }
      const next = advanceOfflineQuizWeeklyBoard(
        saved as OfflineQuizWeeklyBoard | null,
        new Date(),
        boardKey,
      );
      if (next !== saved) await provider.saveGameState(slotId, stateKey, 1, next, 'automatic');
      if (!active) return;
      boardRef.current = next;
      setBoard(next);
      setLoading(false);
    })().catch((cause) => {
      if (!active) return;
      setError(cause instanceof Error ? cause.message : 'The local weekly standings could not be loaded.');
      setLoading(false);
    });
    return () => { active = false; };
  }, [boardKey, progressRevision, provider, slotId, stateKey]);

  useEffect(() => {
    if (!board) return;
    const timer = window.setInterval(() => {
      const nextNow = Date.now();
      setNowMs(nextNow);
      void enqueueBoardUpdate((current) =>
        advanceOfflineQuizWeeklyBoard(current, new Date(nextNow), boardKey));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [board !== null, boardKey, enqueueBoardUpdate]);

  const claim = async (weekStart: string, position: number, score: number) => {
    if (game === 'beast_peggle') return;
    if (busyWeek) return;
    setBusyWeek(weekStart);
    setError('');
    try {
      await provider.claimOfflineWeeklyLeaderboardReward({
        slotId,
        game,
        ...(difficulty ? { difficulty } : {}),
        weekStart,
        position,
        score,
      });
      const saved = await provider.loadGameState<OfflineQuizWeeklyBoard>(slotId, stateKey);
      if (saved && isOfflineQuizWeeklyBoard(saved)) {
        boardRef.current = saved;
        setBoard(saved);
      }
      onProgress();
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
  const scoreLabel = game === 'blackjack'
    ? 'Coins won'
    : game === 'beast_peggle'
      ? 'level score'
      : game === 'beastdoku' ? 'puzzles' : 'wins';
  const projectedReward = localEntry && localEntry.score > 0
    ? offlineWeeklyGameBoardReward(localEntry.position, localEntry.score, boardKey)
    : null;
  const claimableHistory = game === 'beast_peggle' ? [] : (board?.history ?? []).filter((entry) =>
    entry.score > 0 && entry.position !== null && Date.parse(entry.settledAt) <= nowMs);

  return (
    <section className="offline-quiz-leaderboard" aria-labelledby={`${stateKey}-title`}>
      <div className="offline-quiz-leaderboard-heading">
        <div>
          <p className="offline-eyebrow">Offline Android · simulated competitors</p>
          <h3 id={`${stateKey}-title`}>
            Weekly {GAME_LABEL[game]}{difficulty ? ` · ${difficultyLabel(game, difficulty)}` : ''}
          </h3>
        </div>
        {board && <span className="offline-quiz-week-label">Week of {formatWeek(board.weekStart)}</span>}
      </div>
      <p className="offline-quiz-leaderboard-description">
        {game === 'blackjack'
          ? 'Positive Blackjack win payouts count; wagers, losses, and push refunds do not. '
          : game === 'beastdoku'
            ? 'Complete a puzzle at this difficulty to enter. '
            : game === 'beast_peggle'
              ? 'Rank by your highest single-level score. There are no weekly prize payouts. '
            : 'Win this difficulty against the local bot to enter. '}
        Simulated rivals change their scores through the week;
        they never receive prizes.
      </p>

      {loading ? (
        <p className="offline-quiz-leaderboard-note" role="status">Loading the local standings…</p>
      ) : error && !board ? (
        <p className="offline-quiz-leaderboard-note" role="alert">{error}</p>
      ) : board ? (
        <>
          {localEntry && localEntry.score > 0 ? (
            <div className="offline-quiz-player-rank">
              <span>Your {scoreLabel} this week</span>
                <strong>
                  #{localEntry.position} · {localEntry.score.toLocaleString()} {game === 'blackjack'
                  ? 'coins'
                  : game === 'beast_peggle'
                    ? 'points'
                    : game === 'beastdoku'
                      ? localEntry.score === 1 ? 'puzzle' : 'puzzles'
                      : localEntry.score === 1 ? 'win' : 'wins'}
                </strong>
                <span>{game === 'beast_peggle'
                  ? 'Best level score this week'
                  : `Projected reward: ${projectedReward ? rewardLabel(projectedReward) : 'No reward'}`}</span>
            </div>
          ) : (
            <p className="offline-quiz-leaderboard-note">
                {game === 'blackjack'
                ? 'Play and win a Blackjack round to enter this board.'
                : game === 'beastdoku'
                  ? `Complete a ${difficultyLabel(game, difficulty!)} puzzle to enter this board.`
                    : game === 'beast_peggle'
                      ? 'Finish a level to set your weekly high score.'
                      : `Win a ${difficultyLabel(game, difficulty!).toLowerCase()} game to enter this board.`}
            </p>
          )}

          <ol className="offline-quiz-leaderboard-list">
            {ranked.slice(0, 5).map((entry) => (
              <li key={entry.id} className={entry.simulated ? '' : 'is-player'}>
                <span className="offline-quiz-leaderboard-position">#{entry.position}</span>
                <span className="offline-quiz-leaderboard-name">{entry.simulated ? entry.name : 'You'}</span>
                <span className="offline-quiz-leaderboard-score">{entry.score.toLocaleString()}</span>
                <span className="offline-quiz-leaderboard-tag">{entry.simulated ? 'Simulated' : 'You'}</span>
              </li>
            ))}
          </ol>
          <details className="offline-quiz-leaderboard-all">
            <summary>View all simulated competitors</summary>
            <ol className="offline-quiz-leaderboard-list">
              {ranked.filter((entry) => entry.simulated).slice(0, 100).map((entry) => (
                <li key={entry.id}>
                  <span className="offline-quiz-leaderboard-position">#{entry.position}</span>
                  <span className="offline-quiz-leaderboard-name">{entry.name}</span>
                  <span className="offline-quiz-leaderboard-score">{entry.score.toLocaleString()}</span>
                  <span className="offline-quiz-leaderboard-tag">Simulated</span>
                </li>
              ))}
            </ol>
          </details>

          {claimableHistory.length > 0 && (
            <div className="offline-quiz-weekly-claims">
              <h4>Past weekly rewards</h4>
              {claimableHistory.map((entry) => {
                const reward = entry.position === null
                  ? null
                  : offlineWeeklyGameBoardReward(entry.position, entry.score, boardKey);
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
        {game === 'beast_peggle'
          ? 'Weekly standings record the best single-level score. This board does not award prizes.'
          : <>The top 10 earn 11,000–20,000 Coins and 3 Mythical cards; ranks 11–100 earn 10,000 Coins and one Mythical card.
            Other players with a win earn 5,000 Coins and one unowned animal.</>}
      </p>
      <span className="sr-only">Week begins {offlineEasternWeekStart(new Date(nowMs))} Eastern time.</span>
    </section>
  );
}
