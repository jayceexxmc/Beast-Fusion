import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ProceduralArt } from './components/card-traits';
import { OfflineAnimalQuizLeaderboard } from './OfflineAnimalQuizLeaderboard';
import type {
  AnimalQuizOfflineQuestion,
} from './lib/animal-art-quiz-db';
import type {
  OfflineDataProvider,
  OfflineMinigameRewardReceipt,
  OfflineSaveSlot,
} from './lib/data-providers/contracts';
import {
  offlineQuizProgress,
  offlineQuizQuestion,
  type OfflineQuizPayload,
} from './lib/offline-quiz-progress';
import {
  answerOfflineAnimalQuiz,
  attachOfflineAnimalQuizReward,
  createOfflineAnimalQuizPack,
  createOfflineAnimalQuizRun,
  OFFLINE_ANIMAL_QUIZ_QUESTION_SECONDS,
  startOfflineAnimalQuizNextQuestion,
  type OfflineAnimalQuizFeedback,
  type OfflineAnimalQuizRun,
} from './lib/offline-animal-quiz-engine';
import { offlineEasternWeekStart } from './lib/offline-weekly-leaderboard';

const QUIZ_STATE_KEY = 'offline-animal-art-quiz';
const QUIZ_STATE_VERSION = 1;
const QUESTION_TIME_MS = OFFLINE_ANIMAL_QUIZ_QUESTION_SECONDS * 1_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validQuestion(value: unknown): value is AnimalQuizOfflineQuestion {
  if (!isRecord(value) || !Array.isArray(value.options)) return false;
  const options = value.options;
  return typeof value.id === 'string'
    && typeof value.correct_id === 'string'
    && typeof value.correct_name === 'string'
    && options.length === 4
    && new Set(options.map((choice) => isRecord(choice) ? choice.id : null)).size === 4
    && options.every((choice) => isRecord(choice)
      && typeof choice.id === 'string' && typeof choice.name === 'string')
    && options.some((choice) => isRecord(choice)
      && choice.id === value.correct_id && choice.name === value.correct_name)
    && typeof value.species === 'string'
    && typeof value.element === 'string'
    && Number.isSafeInteger(value.art_seed);
}

function validRewardReceipt(value: unknown): value is OfflineMinigameRewardReceipt {
  if (!isRecord(value)) return false;
  return ['balance', 'totalXp', 'level', 'coins', 'accountXp', 'levelUpCoins'].every((key) =>
    Number.isSafeInteger(value[key]) && Number(value[key]) >= 0)
    && Number(value.level) >= 1
    && typeof value.duplicate === 'boolean';
}

function validFeedback(value: unknown): value is OfflineAnimalQuizFeedback {
  if (!isRecord(value)) return false;
  return typeof value.questionId === 'string'
    && typeof value.correctId === 'string'
    && typeof value.correctName === 'string'
    && (value.selectedId == null || typeof value.selectedId === 'string')
    && typeof value.wasCorrect === 'boolean'
    && typeof value.timedOut === 'boolean'
    && typeof value.heartRestored === 'boolean'
    && Number.isSafeInteger(value.reward) && Number(value.reward) >= 0
    && (value.receipt == null || validRewardReceipt(value.receipt))
    && (Number(value.reward) === 0
      || (value.wasCorrect && (!value.receipt || value.receipt.accountXp === value.reward)));
}

function isQuizRun(value: unknown): value is OfflineAnimalQuizRun {
  if (!isRecord(value) || !isRecord(value.payload) || !Array.isArray(value.payload.questions)) return false;
  const payload = value.payload as unknown as OfflineQuizPayload;
  if (payload.questions.length < 50 || !payload.questions.every(validQuestion)
    || !Array.isArray(payload.answers)
    || !Number.isSafeInteger(payload.index) || payload.index < 0) return false;
  const summary = payload.answerSummary;
  const answeredCount = summary?.answered_count ?? payload.answers.length;
  if (!Number.isSafeInteger(answeredCount) || answeredCount !== payload.index) return false;
  let progress: ReturnType<typeof offlineQuizProgress>;
  try {
    progress = offlineQuizProgress(payload);
  } catch {
    return false;
  }
  if (progress.wrongAnswers !== value.wrongAnswers || progress.correctStreak !== value.correctStreak) return false;
  const feedback = value.feedback;
  if (value.status === 'playing') {
    if (typeof value.deadlineAt !== 'string' || !Number.isFinite(Date.parse(value.deadlineAt)) || feedback != null) return false;
  } else if (value.deadlineAt != null || !validFeedback(feedback)) {
    return false;
  }
  if (feedback != null && !validFeedback(feedback)) return false;
  if (feedback && (
    feedback.questionId !== payload.questions[(payload.index - 1 + payload.questions.length) % payload.questions.length]?.id
  )) return false;
  return value.version === 1
    && typeof value.id === 'string'
    && (value.weekStart == null || (typeof value.weekStart === 'string'
      && offlineEasternWeekStart(new Date(`${value.weekStart}T12:00:00Z`)) === value.weekStart))
    && ['playing', 'revealing', 'ended'].includes(String(value.status))
    && ['score', 'bestScore', 'wrongAnswers', 'correctStreak', 'totalCoins', 'totalXp'].every((key) =>
      Number.isSafeInteger(value[key]) && Number(value[key]) >= 0)
    && Number(value.bestScore) >= Number(value.score)
    && Number(value.wrongAnswers) <= 3
    && Number(value.score) === answeredCount - (summary?.wrong_answers.length ?? 0)
    && (value.status === 'playing' ? value.feedback == null : value.feedback != null)
    && (value.status === 'ended' ? value.wrongAnswers === 3 : value.wrongAnswers < 3);
}

function newRunId(): string {
  const id = globalThis.crypto?.randomUUID?.();
  if (!id) throw new Error('This device could not create a local quiz run ID.');
  return id;
}

export function OfflineAnimalQuizPanel({
  provider,
  slot,
  progressRevision,
  onProgress,
}: {
  provider: OfflineDataProvider;
  slot: OfflineSaveSlot;
  progressRevision: number;
  onProgress: () => void;
}) {
  const [run, setRun] = useState<OfflineAnimalQuizRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const runRef = useRef<OfflineAnimalQuizRun | null>(null);
  const busyRef = useRef(false);

  const setCurrentRun = useCallback((next: OfflineAnimalQuizRun | null) => {
    runRef.current = next;
    setRun(next);
  }, []);

  const saveRun = useCallback(async (next: OfflineAnimalQuizRun) => {
    await provider.saveGameState(slot.id, QUIZ_STATE_KEY, QUIZ_STATE_VERSION, next, 'automatic');
    setCurrentRun(next);
  }, [provider, setCurrentRun, slot.id]);

  const loadRun = useCallback(async () => {
    setLoading(true);
    setError('');
    setLoadFailed(false);
    try {
      const saved = await provider.loadGameState<unknown>(slot.id, QUIZ_STATE_KEY);
      if (saved == null) {
        setCurrentRun(null);
      } else if (isQuizRun(saved)) {
        const normalized = !saved.weekStart && saved.status !== 'ended'
          ? { ...saved, weekStart: offlineEasternWeekStart() }
          : saved;
        if (normalized !== saved) {
          await provider.saveGameState(slot.id, QUIZ_STATE_KEY, QUIZ_STATE_VERSION, normalized, 'automatic');
        }
        setCurrentRun(normalized);
      } else {
        throw new Error('The saved Animal Art Quiz run is damaged.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The local quiz could not be loaded.');
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [provider, setCurrentRun, slot.id]);

  useEffect(() => { void loadRun(); }, [loadRun, progressRevision]);
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  const settlePendingReward = useCallback(async (current: OfflineAnimalQuizRun) => {
    const feedback = current.feedback;
    if (!feedback || feedback.reward <= 0 || feedback.receipt) return current;
    const receipt = await provider.awardMinigameReward({
      slotId: slot.id,
      game: 'animal-quiz',
      requestId: `${current.id}:answer:${current.payload.index - 1}`,
      coins: feedback.reward,
      accountXp: feedback.reward,
    });
    const next = attachOfflineAnimalQuizReward(current, receipt);
    await saveRun(next);
    setError('');
    onProgress();
    return next;
  }, [onProgress, provider, saveRun, slot.id]);

  const startRun = async () => {
    if (busyRef.current || loading || loadFailed) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const { OFFLINE_ANIMAL_CATALOG } = await import('./lib/data-providers/offline-animal-catalog');
      const id = newRunId();
      const payload = createOfflineAnimalQuizPack(OFFLINE_ANIMAL_CATALOG, id);
      const next = createOfflineAnimalQuizRun(id, payload, runRef.current?.bestScore ?? 0);
      await saveRun(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'A local Animal Art Quiz run could not be prepared.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const answer = useCallback(async (choiceId: string | null) => {
    const current = runRef.current;
    if (!current || current.status !== 'playing' || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const next = answerOfflineAnimalQuiz(current, choiceId);
      await saveRun(next);
      if (next.feedback && next.feedback.reward > 0) await settlePendingReward(next);
    } catch (cause) {
      setError(cause instanceof Error
        ? `${cause.message} Your answer is saved; retry the reward before continuing.`
        : 'The answer could not be saved.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [saveRun, settlePendingReward]);

  useEffect(() => {
    if (run?.status === 'playing' && run.deadlineAt && nowMs >= Date.parse(run.deadlineAt) && !busy) {
      void answer(null);
    }
  }, [answer, busy, nowMs, run?.deadlineAt, run?.status]);

  const nextQuestion = async () => {
    const current = runRef.current;
    if (!current || current.status !== 'revealing' || busyRef.current) return;
    if (current.feedback?.reward && !current.feedback.receipt) {
      setError('Save the pending reward before moving on.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const next = startOfflineAnimalQuizNextQuestion(current);
      await saveRun(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The next local question could not be saved.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const retryReward = async () => {
    const current = runRef.current;
    if (!current || busyRef.current || !current.feedback?.reward || current.feedback.receipt) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await settlePendingReward(current);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The saved reward could not be applied. Retry safely.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const question = useMemo(() => {
    if (!run) return null;
    if (run.status === 'playing') return offlineQuizQuestion(run.payload);
    const questionId = run.feedback?.questionId;
    return run.payload.questions.find((item) => item.id === questionId) ?? null;
  }, [run]);
  const secondsRemaining = run?.deadlineAt
    ? Math.max(0, Math.ceil((Date.parse(run.deadlineAt) - nowMs) / 1_000))
    : 0;
  const hearts = run ? Math.max(0, 3 - run.wrongAnswers) : 3;

  return (
    <section className="offline-card offline-animal-quiz" aria-labelledby="offline-animal-quiz-title">
      <div className="offline-animal-quiz-heading">
        <div>
          <p className="offline-eyebrow">Solo · local art · no internet</p>
          <h2 id="offline-animal-quiz-title">Animal Art Quiz</h2>
        </div>
        {run && <div className="offline-animal-quiz-score"><span>Best</span><strong>{run.bestScore}</strong></div>}
      </div>
      <p className="offline-animal-quiz-description">
        Identify the animal in the field sketch. You have 15 seconds; seven correct answers in a row restore a heart,
        and three misses end the run. Each answer saves locally.
      </p>

      {loading ? (
        <div className="offline-animal-quiz-message" role="status">Loading your local quiz…</div>
      ) : loadFailed ? (
        <div className="offline-animal-quiz-message" role="alert">
          <strong>Saved quiz data could not be read.</strong>
          <p>Your current run was not replaced. Use the save backup to recover this profile before starting another run.</p>
        </div>
      ) : !run ? (
        <div className="offline-animal-quiz-message">
          <p>Questions are prepared from the animal catalog bundled with this app.</p>
          <button type="button" onClick={() => void startRun()} disabled={busy}>
            {busy ? 'Preparing questions…' : 'Start a local run'}
          </button>
        </div>
      ) : (
        <>
          <div className="offline-animal-quiz-status" aria-live="polite">
            <span>Score <strong>{run.score}</strong></span>
            <span aria-label={`${hearts} hearts remaining`}>Hearts <strong>{'♥'.repeat(hearts)}{'♡'.repeat(3 - hearts)}</strong></span>
            {run.status === 'playing' && <span>Time <strong>{secondsRemaining}s</strong></span>}
          </div>

          {question && (
            <div className="offline-animal-quiz-question">
              <div className="offline-animal-quiz-art">
                <ProceduralArt
                  species={question.species}
                  seed={question.art_seed}
                  element={question.element}
                  label="Unknown animal"
                />
              </div>
              {run.status === 'playing' ? (
                <div className="offline-animal-quiz-choices" aria-label="Choose the animal">
                  {question.options.map((choice) => (
                    <button
                      type="button"
                      key={choice.id}
                      onClick={() => void answer(choice.id)}
                      disabled={busy}
                    >
                      {choice.name}
                    </button>
                  ))}
                </div>
              ) : (
                <div className={`offline-animal-quiz-feedback${run.feedback?.wasCorrect ? ' is-correct' : ' is-wrong'}`} role="status">
                  <strong>
                    {run.feedback?.wasCorrect
                      ? 'Correct'
                      : run.feedback?.timedOut ? 'Time ran out' : 'Not quite'}
                  </strong>
                  <span>This animal is {run.feedback?.correctName}.</span>
                  {run.feedback?.heartRestored && <span>Seven-answer streak restored one heart.</span>}
                  {run.feedback?.reward ? (
                    run.feedback.receipt ? (
                      <span>
                        +{run.feedback.receipt.coins} Coins · +{run.feedback.receipt.accountXp} account XP
                        {run.feedback.receipt.levelUpCoins > 0 ? ` · +${run.feedback.receipt.levelUpCoins} level-up Coins` : ''}
                      </span>
                    ) : (
                      <button type="button" onClick={() => void retryReward()} disabled={busy}>
                        {busy ? 'Saving reward…' : `Retry +${run.feedback.reward} reward`}
                      </button>
                    )
                  ) : null}
                  {run.status === 'ended' ? (
                    <>
                      <span>Run ended after three misses. The result and best score stay in this save.</span>
                      <button
                        type="button"
                        onClick={() => void startRun()}
                        disabled={busy || (!!run.feedback?.reward && !run.feedback.receipt)}
                      >
                        {busy ? 'Preparing…' : 'Start another run'}
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => void nextQuestion()} disabled={busy || (!!run.feedback?.reward && !run.feedback.receipt)}>
                      {busy ? 'Saving…' : 'Next question'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
      {!loadFailed && (
        <OfflineAnimalQuizLeaderboard
          provider={provider}
          slotId={slot.id}
          score={run?.score ?? 0}
          runWeekStart={run?.weekStart}
          onProgress={onProgress}
        />
      )}
      {error && <p className="offline-error" role="alert">{error}</p>}
    </section>
  );
}
