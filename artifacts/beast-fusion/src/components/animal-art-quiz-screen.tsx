import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  Clock3,
  Coins,
  Crown,
  Heart,
  ImageOff,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { ProceduralArt } from '@/components/card-traits';
import { quizDisplayOptions } from '@/lib/quiz-options';
import './animal-art-quiz-screen.css';

type QuizQuestion = {
  id: string;
  imageUrl: string | null;
  artSeed: number;
  element: 'Air' | 'Water' | 'Earth';
  species: string;
  options: { id: string; name: string }[];
};

type QuizFeedback = {
  selectedId: string | null;
  correctId: string;
  isCorrect: boolean;
  heartRestored: boolean;
  correctName: string;
  accountXp: number;
  coins: number;
  milestoneBonus: boolean;
};

type LeaderboardEntry = { position: number; username: string; score: number };

export type AnimalArtQuizScreenProps = {
  untimed?: boolean;
  status: 'ready' | 'playing' | 'paused' | 'ended';
  question: QuizQuestion | null;
  feedback: QuizFeedback | null;
  score: number;
  wrongAnswers: number;
  bestScore: number;
  secondsRemaining: number;
  endReason: 'three_strikes' | 'pause_flag' | 'browser_left' | 'week_closed' | 'offline_complete' | null;
  offlineStatus?: string;
  leaderboard: LeaderboardEntry[];
  ownPosition: number | null;
  leaderboardUpdatedAt: string | null;
  weekLabel: string;
  loading: boolean;
  loadingMoreQuestions?: boolean;
  needsMoreQuestions?: boolean;
  questionPoolUnavailable?: boolean;
  busy: boolean;
  error: string;
  onStart: () => void;
  onAnswer: (choiceId: string) => void;
  onPause: () => void;
  onResume: () => void;
  onRestart: () => void;
  onExit: () => void;
  onRetryLoadMore?: () => void;
  onContinueWithSavedQuestions?: () => void;
  onRefreshLeaderboard: () => void;
};

function endMessage(reason: AnimalArtQuizScreenProps['endReason']) {
  switch (reason) {
    case 'three_strikes':
      return 'Three active misses ended this run. Your score is saved.';
    case 'pause_flag':
      return 'This run has ended. Your earlier correct answers remain on your account.';
    case 'browser_left':
      return 'Leaving the quiz while it was active ended that run.';
    case 'week_closed':
      return 'This quiz week has closed. Your result is shown here, but it cannot enter the next board.';
    case 'offline_complete':
      return 'This offline run is complete. Your result is saved and will be added to your account when you reconnect.';
    default:
      return 'This run has ended. See how your score sits on the weekly board.';
  }
}

function updatedLabel(value: string | null) {
  if (!value) return 'Updated when the board next refreshes';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `Updated ${date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`;
}

export function AnimalArtQuizScreen(props: AnimalArtQuizScreenProps) {
  const {
    untimed = false, status, question, feedback, score, wrongAnswers, bestScore, secondsRemaining,
    endReason, offlineStatus, leaderboard, ownPosition, leaderboardUpdatedAt, weekLabel,
    loading, loadingMoreQuestions = false, needsMoreQuestions = false, questionPoolUnavailable = false,
    busy, error, onStart, onAnswer, onPause, onResume, onRestart, onExit, onRetryLoadMore,
    onContinueWithSavedQuestions,
    onRefreshLeaderboard,
  } = props;

  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  useEffect(() => setFailedImageUrl(null), [question?.id, question?.imageUrl]);
  const displayOptions = useMemo(() => question ? quizDisplayOptions(question.id, question.options) : [], [question]);
  useEffect(() => {
    if (status !== 'playing' || feedback || busy || !question) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName)
      )) return;
      const index = Number(event.key) - 1;
      if (index >= 0 && index < displayOptions.length) {
        event.preventDefault();
        onAnswer(displayOptions[index].id);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [status, feedback, busy, question, displayOptions, onAnswer]);

  const canAnswer = status === 'playing' && !!question && !feedback && !busy;
  const timerPercent = Math.max(0, Math.min(100, (secondsRemaining / 15) * 100));
  const timerUrgent = !feedback && secondsRemaining <= 2;
  const timerSeconds = Math.ceil(Math.max(0, secondsRemaining));

  return (
    <main className={`aaq page-wrap ${status === 'playing' ? 'is-playing' : ''}`} data-testid="page-animal-art-quiz">
      <header className="aaq-head">
        <div className="aaq-title-wrap">
          <div className="eyebrow">Beast Fusion · weekly field challenge</div>
          <h1>Animal <span>Art Quiz</span></h1>
          <p className="aaq-intro">Know the creature by its card art? Trust your eye, then lock in your pick.</p>
        </div>
        <div className="aaq-week"><span className="aaq-week-mark"><Sparkles size={16} /></span><span><small>Current board</small><strong>{weekLabel || 'Weekly challenge'}</strong></span></div>
      </header>

      {error && <div className="aaq-alert" role="alert"><ShieldAlert size={18} /><span>{error}</span></div>}
      {offlineStatus && !needsMoreQuestions && <div className="notice" role="status" data-testid="notice-animalquiz-offline">{offlineStatus}</div>}
      {loadingMoreQuestions && <div className="aaq-more-loading" role="status" aria-live="polite" data-testid="status-animalquiz-loading-more">
        <RefreshCw size={15} /><span>Loading more questions… your next set is on its way.</span>
      </div>}
      {needsMoreQuestions && <div className="aaq-more-retry" role="status" data-testid="status-animalquiz-needs-more">
        <div><strong>{questionPoolUnavailable ? 'Fresh questions are unavailable' : 'More questions are needed'}</strong><p>{offlineStatus || 'Your run and answers are saved. Reconnect to continue.'}</p></div>
        <div className="aaq-more-actions">
          <button className="aaq-button aaq-primary" type="button"
            onClick={questionPoolUnavailable ? onContinueWithSavedQuestions : onRetryLoadMore}
            disabled={busy || (questionPoolUnavailable ? !onContinueWithSavedQuestions : !onRetryLoadMore)}
            data-testid={questionPoolUnavailable ? 'button-animalquiz-continue-saved-questions' : 'button-animalquiz-retry-questions'}>
            {questionPoolUnavailable ? (busy ? 'Saving…' : 'Continue with saved questions') : (busy ? 'Retrying…' : 'Retry loading')}
          </button>
          {!questionPoolUnavailable && <button
            className="aaq-button aaq-secondary"
            type="button"
            onClick={onContinueWithSavedQuestions}
            disabled={busy || !onContinueWithSavedQuestions}
            data-testid="button-animalquiz-continue-saved-questions"
          >
            {busy ? 'Saving…' : 'Continue with saved questions'}
          </button>}
          <button className="aaq-button aaq-secondary" type="button" onClick={onExit} disabled={busy} data-testid="button-animalquiz-finish-saved-run">Finish this run</button>
        </div>
      </div>}

      <div className="aaq-layout">
        <section className="aaq-game" aria-label="Animal Art Quiz">
          <div className="aaq-game-top">
            <div className="aaq-live-label"><span className={`aaq-live-dot ${status === 'playing' ? 'is-live' : ''}`} />{status === 'playing' ? 'Live round' : status === 'paused' ? 'Run paused' : status === 'ended' ? 'Run complete' : 'Ready when you are'}</div>
            {status === 'playing' && (
              <button className="aaq-icon-button" type="button" onClick={onPause} disabled={busy} aria-label="Pause quiz" data-testid="button-animalquiz-pause"><Pause size={17} /><span>Pause</span></button>
            )}
          </div>

          {status === 'ready' && (
            <div className="aaq-state-card aaq-ready">
              <div className="aaq-ready-art" aria-hidden="true"><div className="aaq-orbit orbit-one" /><div className="aaq-orbit orbit-two" /><div className="aaq-card-glyph"><ImageOff size={35} /></div><span className="aaq-art-index">FIELD STUDY 01</span></div>
              <div className="aaq-state-copy">
                <div className="eyebrow">A sharp eye wins</div>
                <h2>Read the art.<br />Name the animal.</h2>
                <p>Each card gives you four species to choose from and 15 seconds to decide, online or offline. Running out of time counts as a mistake. The first correct answer in a run earns <strong>3 account XP</strong> and <strong>3 coins</strong>; each further correct answer adds 1 more to the next reward. Every 10th correct answer also adds 10 XP and coins.</p>
                <div className="aaq-rule-pills"><span><Clock3 size={14} />15 seconds per question</span><span><Heart size={14} />Three misses end a run</span><span><Heart size={14} />7 correct in a row restores a heart</span></div>
                <button className="aaq-button aaq-primary" type="button" onClick={onStart} disabled={busy || loading} data-testid="button-animalquiz-start"><Play size={17} fill="currentColor" />{busy ? 'Preparing 50 questions…' : 'Start quiz'}</button>
              </div>
            </div>
          )}

          {status === 'playing' && (
            question ? (
              <div className="aaq-round" key={question.id}>
                <div className={`aaq-art-frame ${feedback && !feedback.isCorrect ? 'has-wrong' : ''} ${feedback?.isCorrect ? 'has-right' : ''}`} style={{ '--art-seed': `${question.artSeed % 360}deg` } as CSSProperties}>
                  <div className="aaq-art-glint" aria-hidden="true" />
                  {question.imageUrl && failedImageUrl !== question.imageUrl
                    ? <img src={question.imageUrl} alt="Animal card artwork to identify" className="aaq-art-image"
                      onError={() => setFailedImageUrl(question.imageUrl)} />
                    : <div className="aaq-art-image aaq-procedural-art" role="img" aria-label="Procedural animal card artwork">
                      <ProceduralArt species={question.species} seed={question.artSeed} element={question.element} />
                    </div>}
                </div>
                {!untimed && <div className={`aaq-countdown ${timerUrgent ? 'urgent' : ''}`}>
                  <div className="aaq-countdown-heading">
                    <span>{feedback ? 'Answer recorded' : 'Time remaining'}</span>
                    <div className={`aaq-timer ${timerUrgent ? 'urgent' : ''}`} role="timer" aria-label={`${timerSeconds} seconds remaining`} data-testid="text-animalquiz-timer">
                      <Clock3 size={17} /><strong>{timerSeconds}</strong><span>sec</span>
                    </div>
                  </div>
                  <div className={`aaq-timer-track ${timerUrgent ? 'urgent' : ''}`} aria-hidden="true" data-testid="bar-animalquiz-timer"><i style={{ transform: `scaleX(${timerPercent / 100})` }} /></div>
                </div>}
                <div className="aaq-options" role="group" aria-label="Choose the animal">
                  {displayOptions.slice(0, 4).map((option, index) => {
                    const isCorrect = !!feedback && option.id === feedback.correctId;
                    const isSelectedWrong = !!feedback && option.id === feedback.selectedId && !feedback.isCorrect;
                    return <button key={option.id} type="button" className={`aaq-option ${isCorrect ? 'correct' : ''} ${isSelectedWrong ? 'incorrect' : ''}`} disabled={!canAnswer} onClick={() => onAnswer(option.id)} aria-pressed={feedback?.selectedId === option.id} data-testid={`button-animalquiz-answer-${index + 1}`}>
                      <span className="aaq-option-key">{index + 1}</span><span className="aaq-option-name">{option.name}</span>
                      {isCorrect && feedback && <Check size={17} aria-label="Correct answer" />}
                      {isSelectedWrong && <X size={17} aria-label="Your choice" />}
                    </button>;
                  })}
                </div>
                {feedback && <div className={`aaq-feedback ${feedback.isCorrect ? 'good' : 'miss'}`} role="status" aria-live="polite" data-testid="status-animalquiz-feedback">
                  {feedback.isCorrect ? <Check size={17} /> : <X size={17} />}
                  <span>{feedback.isCorrect ? `Correct — ${feedback.correctName}. +${feedback.accountXp} XP and +${feedback.coins} coins.${feedback.milestoneBonus ? ' 10-answer bonus!' : ''}${feedback.heartRestored ? ' Heart restored!' : ''}` : `${feedback.selectedId === null ? 'Time’s up' : 'Not quite'}. The animal was ${feedback.correctName}.`}</span>
                </div>}
              </div>
            ) : (
              <div className="aaq-state-card aaq-empty-question" role="status">
                {loading ? <><div className="aaq-skeleton aaq-skeleton-art" /><div className="aaq-skeleton-copy"><i /><i /><i /></div><span className="sr-only">Loading the next animal card…</span></> : <><ImageOff size={28} /><h2>Next card is on its way</h2><p>The question is not available right now. Your run state is preserved.</p></>}
              </div>
            )
          )}

          {status === 'paused' && (
            <div className="aaq-state-card aaq-paused">
              <div className="aaq-pause-mark"><Pause size={27} /></div>
              <div className="eyebrow">Your run is safe</div><h2>Take your time.</h2>
              <p>This run is saved while paused. You can leave and come back later to resume with your current score of <strong>{score}</strong>.</p>
              <div className="aaq-actions"><button className="aaq-button aaq-primary" type="button" onClick={onResume} disabled={busy} data-testid="button-animalquiz-resume"><Play size={16} fill="currentColor" />{busy ? 'Resuming…' : 'Resume run'}</button><button className="aaq-button aaq-secondary" type="button" onClick={onExit} disabled={busy} data-testid="button-animalquiz-exit-paused"><ArrowLeft size={16} />Leave quiz</button></div>
              <small>Your paused run will be waiting when you return.</small>
            </div>
          )}

          {status === 'ended' && (
            <div className="aaq-state-card aaq-ended">
              <div className="aaq-end-icon">{wrongAnswers >= 3 ? <ShieldAlert size={27} /> : <Trophy size={27} />}</div>
              <div className="eyebrow">Run ended</div><h2>{wrongAnswers >= 3 ? 'Three strikes.' : 'Field notes filed.'}</h2>
              <p>{endMessage(endReason)}</p>
              <div className="aaq-final-score"><span>Your score</span><strong>{score}</strong><small>Best: {bestScore}</small></div>
              <div className="aaq-actions"><button className="aaq-button aaq-primary" type="button" onClick={onRestart} disabled={busy} data-testid="button-animalquiz-restart"><RefreshCw size={16} />{busy ? 'Starting…' : 'Play again'}</button><button className="aaq-button aaq-secondary" type="button" onClick={onExit} disabled={busy} data-testid="button-animalquiz-exit"><ArrowLeft size={16} />Exit quiz</button></div>
            </div>
          )}

          {status === 'playing' && (
            <div className="aaq-score-strip" aria-label="Run stats">
              <div><span>Score</span><strong data-testid="text-animalquiz-score">{score}</strong></div>
              <div className="aaq-strikes" aria-label={`${wrongAnswers} of 3 wrong answers`}>
                <span>Misses</span><span className="aaq-hearts">{[0, 1, 2].map((strike) => {
                  const remaining = strike < Math.max(0, 3 - wrongAnswers);
                  return <Heart key={strike} size={16} fill={remaining ? 'currentColor' : 'none'} className={remaining ? 'remaining' : ''} aria-hidden="true" />;
                })}</span><strong>{wrongAnswers}/3</strong>
              </div>
              <div><span>Personal best</span><strong>{bestScore}</strong></div>
            </div>
          )}
        </section>

        <aside className="aaq-side">
          <section className="aaq-rewards">
            <div className="aaq-side-heading"><span className="aaq-side-icon"><Award size={17} /></span><div><div className="eyebrow">Every right answer</div><h2>Keep the rewards</h2></div></div>
            <div className="aaq-reward-row"><span className="aaq-reward-symbol xp">XP</span><span><strong>3 XP on the first correct answer</strong><small>Each later correct answer raises the next reward by 1</small></span><Check size={15} /></div>
            <div className="aaq-reward-row"><span className="aaq-reward-symbol coin"><Coins size={17} /></span><span><strong>3 coins on the first correct answer</strong><small>Every 10th correct answer adds 10 XP and coins</small></span><Check size={15} /></div>
            <p className="aaq-reward-note">The reward keeps increasing through the run, even after a missed answer.</p>
          </section>

          <section className="aaq-board">
            <div className="aaq-board-heading"><div className="aaq-side-heading"><span className="aaq-side-icon board"><Trophy size={17} /></span><div><div className="eyebrow">Weekly streak board</div><h2>Top 100</h2></div></div>
              <button className="aaq-refresh" type="button" onClick={onRefreshLeaderboard} disabled={busy || loading} aria-label="Refresh leaderboard" data-testid="button-animalquiz-refresh-board"><RefreshCw size={15} /></button>
            </div>
            <p className="aaq-board-copy">Build your streak and score a place among this week’s top 100.</p>
            {ownPosition !== null && <div className="aaq-own-rank"><span>Your place</span><strong>#{ownPosition}</strong></div>}
            {loading && leaderboard.length === 0 ? (
              <div className="aaq-board-skeleton" aria-label="Loading weekly leaderboard"><i /><i /><i /></div>
            ) : leaderboard.length ? (
              <ol className="aaq-leaderboard" aria-label="Weekly Animal Art Quiz leaderboard">
                {leaderboard.slice(0, 5).map((entry) => <li key={`${entry.position}-${entry.username}`} className={entry.position === ownPosition ? 'is-you' : ''} data-testid={`row-animalquiz-leader-${entry.position}`}>
                  <span className={`aaq-rank ${entry.position <= 3 ? `top-${entry.position}` : ''}`}>{entry.position <= 3 ? <Crown size={13} /> : entry.position}</span><span className="aaq-player">{entry.username}</span><strong>{entry.score}</strong>
                </li>)}
              </ol>
            ) : (
              <div className="aaq-board-empty"><Trophy size={19} /><span>{loading ? 'Opening the weekly board…' : 'No scores on the board yet.'}</span></div>
            )}
            <div className="aaq-prize-note"><Sparkles size={16} /><p><strong>Weekly prizes</strong><br />The usual minigame coin and Mythic prize ladder rewards top placements. Ranks 1–10 also earn an extra Blessed Crate.</p></div>
            <div className="aaq-updated">{updatedLabel(leaderboardUpdatedAt)}</div>
          </section>
        </aside>
      </div>
      <footer className="aaq-footnote"><span>Animal recognition · card artwork only</span><span>Three wrong answers end an active run</span></footer>
    </main>
  );
}

export default AnimalArtQuizScreen;
