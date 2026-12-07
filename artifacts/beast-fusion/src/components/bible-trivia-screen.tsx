import {
  ArrowLeft, ArrowRight, Award, BookOpen, Check, ChevronDown, Clock3, Coins, Crown, Heart,
  Pause, Play, RefreshCw, ScrollText, ShieldAlert, Sparkles, Trophy, X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { BibleTriviaCosmeticReward } from '@/lib/bible-trivia-db';
import './bible-trivia-screen.css';

export type BibleTriviaSet = {
  id: string;
  title: string;
  description: string;
  answered: number;
  total: 120;
  completed: boolean;
};

export type BibleTriviaQuestion = {
  id: string;
  prompt: string;
  options: { id: string; text: string }[];
};

export type BibleTriviaFeedback = {
  selectedId: string | null;
  correctId: string;
  correctAnswer: string;
  reference: string;
  explanation: string;
  isCorrect: boolean;
  heartRestored: boolean;
  accountXp: number;
  coins: number;
  milestoneBonus: boolean;
  completionReward?: BibleTriviaCosmeticReward | null;
};

export type BibleTriviaLeaderboardEntry = { position: number; username: string; score: number };

export type BibleTriviaScreenProps = {
  sets: BibleTriviaSet[];
  status: 'ready' | 'playing' | 'paused' | 'ended';
  currentSet: BibleTriviaSet | null;
  selectedSet: string | null;
  selectedSetProgress: number;
  question: BibleTriviaQuestion | null;
  feedback: BibleTriviaFeedback | null;
  completionReward: BibleTriviaCosmeticReward | null;
  score: number;
  misses: number;
  correctStreak: number;
  bestScore: number;
  secondsRemaining: number;
  offlineStatus: string;
  loading: boolean;
  busy: boolean;
  error: string;
  endReason: string | null;
  canContinueSetStreak: boolean;
  weekLabel: string;
  leaderboard: BibleTriviaLeaderboardEntry[];
  ownRank: number | null;
  updatedAt: string | null;
  onSelectSet: (setId: string) => void;
  onStart: () => void;
  onAnswer: (choiceId: string) => void;
  onPause: () => void;
  onResume: () => void;
  onRestart: () => void;
  onNext: () => void;
  onExit: () => void;
  onRefreshLeaderboard: () => void;
  onDismissCompletionReward: () => void;
};

function updatedLabel(value: string | null) {
  if (!value) return 'Updated when the board next refreshes';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : `Updated ${date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`;
}

function promptPresentation(prompt: string) {
  const divider = '\nAnswered by\n';
  const dividerIndex = prompt.indexOf(divider);
  if (dividerIndex >= 0) {
    return {
      question: prompt.slice(0, dividerIndex).trim(),
      answer: prompt.slice(dividerIndex + divider.length).trim(),
    };
  }

  // Keep already-open rounds readable after this format update.
  const legacy = prompt.match(/^True or false:\s*“([\s\S]+?)” answers “([\s\S]+?)”$/);
  if (legacy) return { question: `“${legacy[2]}”`, answer: `“${legacy[1]}”` };
  return { question: prompt, answer: null };
}

export function BibleTriviaScreen(props: BibleTriviaScreenProps) {
  const {
    sets, status, currentSet, selectedSet, selectedSetProgress, question, feedback, completionReward, score,
    misses, correctStreak, bestScore, secondsRemaining, offlineStatus, loading, busy, error,
    endReason, canContinueSetStreak, weekLabel, leaderboard, ownRank, updatedAt, onSelectSet, onStart, onAnswer,
    onPause, onResume, onRestart, onNext, onExit, onRefreshLeaderboard, onDismissCompletionReward,
  } = props;
  const canAnswer = status === 'playing' && !!question && !feedback && !busy;
  const timerPercent = Math.max(0, Math.min(100, (secondsRemaining / 30) * 100));
  const timerSeconds = Math.ceil(Math.max(0, secondsRemaining));
  const selectedSetDetails = sets.find((set) => set.id === selectedSet) ?? currentSet;
  const finished = !!selectedSetDetails?.completed;
  const promptParts = question ? promptPresentation(question.prompt) : null;
  const trueChoice = question?.options.find((option) => option.text.trim().toLowerCase() === 'true');
  const falseChoice = question?.options.find((option) => option.text.trim().toLowerCase() === 'false');
  const answerOptions = trueChoice && falseChoice
    ? [trueChoice, falseChoice]
    : question?.options ?? [];
  const [openSetSections, setOpenSetSections] = useState<Record<string, boolean>>({});
  const normalSets = sets.filter((set) => set.id.startsWith('normal-'));
  const hardSets = sets.filter((set) => !set.id.startsWith('normal-'));
  const hardMultipleChoiceSets = hardSets.filter((set) => !set.id.startsWith('tf-') && !set.id.startsWith('who-'));
  const hardTrueFalseSets = hardSets.filter((set) => set.id.startsWith('tf-'));
  const hardWhoSaidSets = hardSets.filter((set) => set.id.startsWith('who-'));

  useEffect(() => {
    if (!selectedSet) return;
    const isNormal = selectedSet.startsWith('normal-');
    const hardSection = selectedSet.startsWith('tf-')
      ? 'hard-true-false'
      : selectedSet.startsWith('who-')
        ? 'hard-who-said'
        : 'hard-multiple-choice';
    setOpenSetSections((current) => ({
      ...current,
      normal: isNormal,
      hard: !isNormal,
      ...(isNormal ? {} : { [hardSection]: true }),
    }));
  }, [selectedSet]);

  const renderSetList = (groupSets: BibleTriviaSet[]) => <div className="bts-set-list" role="group" aria-label="Bible Trivia question sets">
    {groupSets.map((set) => {
      const isSelected = selectedSet === set.id;
      const progress = Math.max(0, Math.min(100, set.answered / set.total * 100));
      const number = sets.findIndex((entry) => entry.id === set.id) + 1;
      return (
        <button className={`bts-set ${isSelected ? 'selected' : ''} ${set.completed ? 'complete' : ''}`} key={set.id}
          type="button" onClick={() => onSelectSet(set.id)} aria-pressed={isSelected}
          disabled={busy} data-testid={`button-bibletrivia-set-${set.id}`}>
          <span className="bts-set-number">{String(number).padStart(2, '0')}</span>
          <span className="bts-set-copy"><strong>{set.title}</strong><small>{set.description}</small>
            <span className="bts-progress"><i style={{ transform: `scaleX(${progress / 100})` }} /></span>
            <span className="bts-progress-caption">{set.completed ? 'Set complete' : `${set.answered} of ${set.total} answered`}</span>
          </span>
          {set.completed ? <Check className="bts-set-check" size={16} /> : <span className="bts-set-arrow" aria-hidden="true">↗</span>}
        </button>
      );
    })}
  </div>;

  const renderSection = (id: string, title: string, count: number, children: ReactNode, className = '') => {
    const open = !!openSetSections[id];
    return <section className={`bts-set-section ${className}${open ? ' open' : ''}`}>
      <h3>
        <button type="button" className="bts-set-section-toggle" aria-expanded={open}
          aria-controls={`bts-set-section-${id}`} onClick={() => setOpenSetSections((current) => ({ ...current, [id]: !current[id] }))}
          data-testid={`button-bibletrivia-section-${id}`}>
          <span className="bts-set-section-copy"><strong>{title}</strong><small>{count} {count === 1 ? 'set' : 'sets'}</small></span>
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      </h3>
      <div id={`bts-set-section-${id}`} className="bts-set-section-content" hidden={!open}>{children}</div>
    </section>;
  };

  return (
    <main className="bts page-wrap" data-testid="page-bible-trivia">
      <header className="bts-head">
        <div className="bts-title">
          <div className="eyebrow">Beast Fusion · Scripture challenge</div>
          <h1>Bible <span>Trivia</span></h1>
          <p>Explore Scripture, recall the detail, and keep a winning run going across sets.</p>
        </div>
        <div className="bts-week"><span className="bts-week-icon"><BookOpen size={17} /></span><span><small>Weekly challenge</small><strong>{weekLabel || 'This week'}</strong></span></div>
      </header>

      {error && <div className="bts-alert" role="alert"><ShieldAlert size={18} /><span>{error}</span></div>}
      {offlineStatus && <div className="bts-offline" role="status">{offlineStatus}</div>}

      <div className="bts-layout">
        <section className="bts-game" aria-label="Bible Trivia">
          <div className="bts-game-top">
            <div className="bts-live"><i className={status === 'playing' ? 'is-live' : ''} />{status === 'playing' ? 'Live round' : status === 'paused' ? 'Run paused' : status === 'ended' ? 'Run complete' : 'Choose your passage'}</div>
            {status === 'playing' && !feedback && <button className="bts-pause" type="button" onClick={onPause} disabled={busy} aria-label="Pause Bible Trivia" data-testid="button-bibletrivia-pause"><Pause size={16} />Pause</button>}
          </div>

          {status === 'ready' && (
            <div className="bts-ready">
              <div className="bts-selection">
                <div className="bts-selection-heading">
                  <div><span className="eyebrow">Choose a question set</span><h2>Where will you begin?</h2></div>
                  <span className="bts-set-count">{String(sets.length).padStart(2, '0')} <small>collections</small></span>
                </div>
                {loading && sets.length === 0 ? (
                  <div className="bts-set-skeleton" role="status" aria-label="Loading question sets"><i /><i /><i /></div>
                ) : (
                  <div className="bts-set-sections">
                    {renderSection('normal', 'Normal Trivia', normalSets.length,
                      normalSets.length ? renderSetList(normalSets) : <p className="bts-set-section-empty">Normal sets are being prepared.</p>,
                      'bts-set-section-normal')}
                    {renderSection('hard', 'Hard Trivia', hardSets.length,
                      <div className="bts-set-section-nested">
                        {renderSection('hard-multiple-choice', 'Multiple Choice', hardMultipleChoiceSets.length, renderSetList(hardMultipleChoiceSets), 'bts-set-section-nested-item')}
                        {renderSection('hard-true-false', 'True or False', hardTrueFalseSets.length, renderSetList(hardTrueFalseSets), 'bts-set-section-nested-item')}
                        {renderSection('hard-who-said', 'Who Said This?', hardWhoSaidSets.length, renderSetList(hardWhoSaidSets), 'bts-set-section-nested-item')}
                      </div>,
                      'bts-set-section-hard')}
                  </div>
                )}
              </div>
              <aside className="bts-ready-note">
                <div className="bts-book-art" aria-hidden="true"><span /><ScrollText size={46} strokeWidth={1.25} /><i>THE WORD</i></div>
                <span className="eyebrow">A thoughtful run</span>
                {canContinueSetStreak && !finished ? <>
                  <h2>Keep your run going.</h2>
                  <p>You have <strong>{score} correct answers</strong>, <strong>{Math.max(0, 3 - misses)} hearts</strong>, and a <strong>{correctStreak}-answer streak</strong>. They carry forward when you choose the next set.</p>
                </> : finished ? <>
                  <h2>That set is complete.</h2>
                  <p>You’ve answered every question in <strong>{selectedSetDetails?.title}</strong>. Replay it any time; every correct answer earns rewards.</p>
                </> : <>
                  <h2>Know the text.<br />Trust your recall.</h2>
                  <p>Choose a Normal set for easier questions, or Hard for the original collections. Correct Hard answers earn double account XP and coins. Each set holds 120 questions.</p>
                  <div className="bts-rule-list"><span><Clock3 size={14} />30 seconds per question</span><span><Heart size={14} />Three misses end the run</span><span><Heart size={14} />A 7-answer streak restores a heart</span></div>
                </>}
                <button className="bts-button bts-primary" type="button" onClick={onStart}
                  disabled={busy || loading || !selectedSet} data-testid="button-bibletrivia-start">
                  <Play size={16} fill="currentColor" />{busy ? 'Starting…' : finished ? 'Replay this set' : 'Begin this set'}
                </button>
              </aside>
            </div>
          )}

          {status === 'playing' && (
            question ? <div className="bts-round" key={question.id}>
              <div className="bts-round-heading">
                <div><span className="eyebrow">Current passage</span><h2>{currentSet?.title ?? 'Bible Trivia'}</h2></div>
                <span className="bts-progress-chip">{selectedSetProgress} <small>answered</small></span>
              </div>
              <div className={`bts-timer ${timerSeconds <= 3 && !feedback ? 'urgent' : ''}`}>
                <div className="bts-timer-head"><span>{feedback ? 'Answer recorded' : 'Time to answer'}</span><span role="timer" aria-label={`${timerSeconds} seconds remaining`} data-testid="text-bibletrivia-timer"><Clock3 size={16} /><strong>{timerSeconds}</strong><small>sec</small></span></div>
                <div className="bts-timer-track" aria-hidden="true"><i style={{ transform: `scaleX(${timerPercent / 100})` }} /></div>
              </div>
              <div className={`bts-prompt-card ${promptParts?.answer ? 'has-answer' : ''}`}>
                <span className="bts-prompt-label"><BookOpen size={14} /> Test your knowledge</span>
                <h3>{promptParts?.question ?? question.prompt}</h3>
                {promptParts?.answer && <div className="bts-answered-by"><span>Answered by</span><p>{promptParts.answer}</p></div>}
                <span className="bts-reference-hint">{promptParts?.answer ? 'Review the passage after answering' : 'A citation follows your answer'}</span>
              </div>
              <div className="bts-answer-heading"><span className="eyebrow">Choose one answer</span><span>{answerOptions.length === 2 ? 'True or False' : `${answerOptions.length} choices`}</span></div>
              <div className="bts-options" role="group" aria-label="Answer choices">
                {answerOptions.map((option, index) => {
                  const isCorrect = !!feedback && option.id === feedback.correctId;
                  const isWrong = !!feedback && option.id === feedback.selectedId && !feedback.isCorrect;
                  return <button key={option.id} type="button" className={`bts-option ${isCorrect ? 'correct' : ''} ${isWrong ? 'incorrect' : ''}`}
                    onClick={() => onAnswer(option.id)} disabled={!canAnswer} aria-pressed={feedback?.selectedId === option.id}
                    data-testid={`button-bibletrivia-answer-${index + 1}`}>
                    <span className="bts-option-key">{String.fromCharCode(65 + index)}</span><span>{option.text}</span>
                    {isCorrect && <Check size={17} aria-label="Correct answer" />}{isWrong && <X size={17} aria-label="Your answer" />}
                  </button>;
                })}
              </div>
              {feedback && <div className={`bts-feedback ${feedback.isCorrect ? 'good' : 'miss'}`} role="status" aria-live="polite" data-testid="status-bibletrivia-feedback">
                <span className="bts-feedback-mark">{feedback.isCorrect ? <Check size={17} /> : <X size={17} />}</span>
                <div><strong>{feedback.isCorrect ? 'Well remembered.' : feedback.selectedId === null ? 'Time is up.' : 'Not quite.'}</strong>
                  <p>{feedback.isCorrect ? `+${feedback.accountXp} account XP · +${feedback.coins} coins${feedback.milestoneBonus ? ' · milestone bonus' : ''}${feedback.heartRestored ? ' · a heart has been restored' : ''}` : `The answer is ${feedback.correctAnswer}.`}</p>
                    <small><BookOpen size={13} />{feedback.reference}</small>
                  <p className="bts-explanation">{feedback.explanation}</p>
                </div>
              </div>}
              {feedback && <div className="bts-next-action">
                <span>Review the answer and explanation, then continue when you’re ready.</span>
                <button className="bts-button bts-primary" type="button" onClick={onNext} disabled={busy} data-testid="button-bibletrivia-next">
                  Next question<ArrowRight size={15} />
                </button>
              </div>}
            </div> : <div className="bts-question-empty" role="status">
              {loading ? <><div className="bts-skeleton" /><div className="bts-skeleton short" /><div className="bts-skeleton" /><span className="sr-only">Loading the next question…</span></> : <><BookOpen size={28} /><h2>Next question on its way</h2><p>Your run is preserved while the next Scripture question becomes available.</p></>}
            </div>
          )}

          {status === 'paused' && <div className="bts-state">
            <div className="bts-state-mark"><Pause size={25} /></div><span className="eyebrow">Your place is kept</span><h2>Take a quiet moment.</h2>
            <p>Your run is saved while paused. You can leave and come back later to resume with <strong>{3 - misses} {3 - misses === 1 ? 'heart' : 'hearts'}</strong> remaining and your score of <strong>{score}</strong>.</p>
            <div className="bts-actions"><button className="bts-button bts-primary" type="button" onClick={onResume} disabled={busy} data-testid="button-bibletrivia-resume"><Play size={16} fill="currentColor" />{busy ? 'Resuming…' : 'Resume run'}</button><button className="bts-button bts-secondary" type="button" onClick={onExit} disabled={busy} data-testid="button-bibletrivia-exit-paused"><ArrowLeft size={16} />Leave trivia</button></div>
          </div>}

          {status === 'ended' && <div className="bts-state">
            <div className="bts-state-mark ended">{misses >= 3 ? <ShieldAlert size={26} /> : <Trophy size={26} />}</div>
            <span className="eyebrow">Run complete</span><h2>{misses >= 3 ? 'Three misses.' : 'A passage well kept.'}</h2>
            <p>{endReason || 'Your run has ended. Choose another set to continue your Scripture challenge.'}</p>
            {feedback && !feedback.isCorrect && <div className="bts-feedback miss" role="status" aria-live="polite" data-testid="status-bibletrivia-final-answer">
              <span className="bts-feedback-mark"><X size={17} /></span>
              <div><strong>{feedback.selectedId === null ? 'Time is up.' : 'The correct answer'}</strong>
                <p>The answer is {feedback.correctAnswer}.</p>
                <small><BookOpen size={13} />{feedback.reference}</small>
                <p className="bts-explanation">{feedback.explanation}</p>
              </div>
            </div>}
            <div className="bts-final-score"><span>Run score</span><strong>{score}</strong><small>Personal best · {bestScore}</small></div>
             <div className="bts-actions"><button className="bts-button bts-primary" type="button" onClick={onRestart} disabled={busy} data-testid="button-bibletrivia-restart"><RefreshCw size={16} />{busy ? 'Starting…' : sets.find((set) => set.id === selectedSet)?.completed ? 'Replay this set' : 'Continue this set'}</button><button className="bts-button bts-secondary" type="button" onClick={onExit} disabled={busy} data-testid="button-bibletrivia-exit"><ArrowLeft size={16} />Choose a set</button></div>
          </div>}

          {status === 'playing' && <div className="bts-score-strip" aria-label="Run statistics">
            <div><span>Score</span><strong data-testid="text-bibletrivia-score">{score}</strong></div>
            <div className="bts-hearts-stat"><span>Hearts</span><span className="bts-hearts" aria-label={`${Math.max(0, 3 - misses)} of 3 hearts remaining`}>{[0, 1, 2].map((heart) => {
              const remaining = heart < Math.max(0, 3 - misses);
              return <Heart key={heart} size={16} fill={remaining ? 'currentColor' : 'none'} className={remaining ? 'remaining' : ''} aria-hidden="true" />;
            })}</span><strong>{Math.max(0, 3 - misses)} left</strong></div>
            <div><span>Streak</span><strong>{correctStreak}<small> / 7</small></strong></div>
            <div><span>Best score</span><strong>{bestScore}</strong></div>
          </div>}
        </section>

        <aside className="bts-side">
          <section className="bts-rewards">
            <div className="bts-side-heading"><span className="bts-side-icon"><Award size={17} /></span><div><div className="eyebrow">Earn as you learn</div><h2>Rewards for recall</h2></div></div>
            <div className="bts-reward-row"><span className="bts-reward-symbol xp">XP</span><span><strong>Account XP</strong><small>Normal starts at 3; +1 per correct answer, plus +10 every 10. Hard doubles it.</small></span><Check size={15} /></div>
            <div className="bts-reward-row"><span className="bts-reward-symbol coin"><Coins size={17} /></span><span><strong>Coins</strong><small>Normal starts at 3; +1 per correct answer, plus +10 every 10. Hard doubles it.</small></span><Check size={15} /></div>
            <p className="bts-reward-note">Answer carefully. The citation after each response points you back to the source.</p>
          </section>
          <section className="bts-board">
            <div className="bts-board-heading"><div className="bts-side-heading"><span className="bts-side-icon board"><Trophy size={17} /></span><div><div className="eyebrow">Weekly standings</div><h2>Trivia board</h2></div></div>
              <button className="bts-refresh" type="button" onClick={onRefreshLeaderboard} disabled={busy || loading} aria-label="Refresh weekly leaderboard" data-testid="button-bibletrivia-refresh"><RefreshCw size={15} /></button>
            </div>
            <p className="bts-board-copy">See where your Scripture knowledge stands this week.</p>
            {ownRank !== null && <div className="bts-own-rank"><span>Your place</span><strong>#{ownRank}</strong></div>}
            {loading && leaderboard.length === 0 ? <div className="bts-board-skeleton" role="status" aria-label="Loading leaderboard"><i /><i /><i /></div> :
              leaderboard.length ? <ol className="bts-leaderboard" aria-label="Weekly Bible Trivia leaderboard">
                {leaderboard.slice(0, 5).map((entry) => <li key={`${entry.position}-${entry.username}`} className={entry.position === ownRank ? 'is-you' : ''} data-testid={`row-bibletrivia-leader-${entry.position}`}>
                  <span className={`bts-rank ${entry.position <= 3 ? `top-${entry.position}` : ''}`}>{entry.position <= 3 ? <Crown size={13} /> : entry.position}</span><span className="bts-player">{entry.username}</span><strong>{entry.score}</strong>
                </li>)}
              </ol> : <div className="bts-board-empty"><Trophy size={19} /><span>{loading ? 'Opening the weekly board…' : 'No scores on the board yet.'}</span></div>}
            <div className="bts-board-note"><Sparkles size={15} /><p><strong>Weekly prizes</strong><br />Build a strong score to climb the standings and claim the weekly rewards.</p></div>
            <div className="bts-updated">{updatedLabel(updatedAt)}</div>
          </section>
        </aside>
      </div>
      {completionReward && <div className="bts-cosmetic-backdrop" role="presentation">
        <section className="bts-cosmetic-dialog" role="dialog" aria-modal="true" aria-labelledby="bts-cosmetic-title"
          data-testid="dialog-bibletrivia-cosmetic-reward">
          <button className="bts-cosmetic-close" type="button" onClick={onDismissCompletionReward} aria-label="Close cosmetic reward">
            <X size={19} />
          </button>
          <div className="bts-cosmetic-symbol" aria-hidden="true">{completionReward.symbol}</div>
          <span className="eyebrow">Set reward</span>
          <h2 id="bts-cosmetic-title">A new cosmetic</h2>
          <p><strong>{completionReward.name}</strong> has been added to your collection.</p>
          <span className="bts-cosmetic-kind">{completionReward.kind.replace("_", " ")}</span>
          <button className="bts-button bts-primary" type="button" onClick={onDismissCompletionReward}
            data-testid="button-bibletrivia-reward-continue">Continue</button>
        </section>
      </div>}
      <footer className="bts-foot"><span>Scripture knowledge · text-based questions</span><span>Three misses end an active run</span></footer>
    </main>
  );
}

export default BibleTriviaScreen;
