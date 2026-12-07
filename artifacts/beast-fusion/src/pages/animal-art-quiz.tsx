import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { useSoundEvents, useGameVictory, useGameDefeat } from '@/components/game-audio';
import { quizSoundEvents } from '@/lib/game-sound-events';
import { useLocation } from 'wouter';
import { AnimalArtQuizScreen } from '@/components/animal-art-quiz-screen';
import { MinigameTreasureBonus } from '@/components/minigame-treasure-bonus';
import {
  animalQuizAnswer, animalQuizLeave, animalQuizLeaveBeacon, animalQuizNext,
  animalQuizPause, animalQuizResume, animalQuizStart, animalQuizState,
  animalQuizOfflinePrepare, animalQuizOfflineComplete, animalQuizOfflineExtend,
  AnimalQuizError, type AnimalQuizState, type AnimalQuizOfflineResult, type AnimalQuizOfflinePack,
} from '@/lib/animal-art-quiz-db';
import { offlineQuizProgress, offlineQuizQuestion, offlineQuizResult, recordOfflineQuizAnswer, type OfflineQuizPayload } from '@/lib/offline-quiz-progress';
import { cardImageUrl, requireDb, SHARED_ART_PREFIX } from '@/lib/beast-db';
import { loadMinigameWeekly } from '@/lib/minigame-weekly-db';
import {
  listOfflineSessions, listPendingOfflineCompletions, markOfflineCompletionSynced,
  queueOfflineCompletion, removeSyncedOfflineCompletion, saveOfflineSession,
  type OfflineSession,
} from '@/lib/offline-minigame-store';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const errText = playerErrorMessage;
const BOARD_REFRESH_MS = 60_000;
const QUESTION_TIME_SECONDS = 15;
const QUESTION_TIME_MS = QUESTION_TIME_SECONDS * 1_000;
const INITIAL_QUESTION_PACK_SIZE = 50;
type OfflineQuizSession = OfflineSession<OfflineQuizPayload, AnimalQuizState>;

class IncompleteAnimalQuizPackError extends Error {}

function weekLabel(weekStart?: string) {
  if (!weekStart) return 'This Eastern week';
  const start = new Date(`${weekStart}T12:00:00Z`);
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const fmt = (value: Date) => value.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
  return `Eastern week · ${fmt(start)}–${fmt(end)}`;
}

export function AnimalArtQuizPage({ refresh, notify }: { refresh: () => void; notify: Notify }) {
  const [, navigate] = useLocation();
  const [state, setState] = useState<AnimalQuizState | null>(null);
  useSoundEvents(state?.run?.id ? `quiz:${state.run.id}` : undefined, state, quizSoundEvents);
  const quizLost = state?.status === 'ended' && (state.end_reason === 'three_strikes' || (state.end_reason === 'offline_complete' && state.score === 0));
  useGameVictory(state?.run?.id ? `quiz:${state.run.id}` : undefined,
    state?.status === 'ended' && !quizLost && state.end_reason === 'offline_complete' && state.score > 0,
    state?.status === 'playing' || state?.status === 'revealing');
  useGameDefeat(state?.run?.id ? `quiz:${state.run.id}` : undefined, quizLost,
    state?.status === 'playing' || state?.status === 'revealing');
  const stateRef = useRef<AnimalQuizState | null>(null);
  const [offlineSession, setOfflineSession] = useState<OfflineQuizSession | null>(null);
  const offlineSessionRef = useRef<OfflineQuizSession | null>(null);
  const [offlineStatus, setOfflineStatus] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [leaderboard, setLeaderboard] = useState<{ position: number; username: string; score: number }[]>([]);
  const [ownPosition, setOwnPosition] = useState<number | null>(null);
  const [leaderboardUpdatedAt, setLeaderboardUpdatedAt] = useState<string | null>(null);
  const [week, setWeek] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMoreQuestions, setLoadingMoreQuestions] = useState(false);
  const [needsMoreQuestions, setNeedsMoreQuestions] = useState(false);
  const [questionPoolUnavailable, setQuestionPoolUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const [serverSkew, setServerSkew] = useState(0);
  const [secondsRemaining, setSecondsRemaining] = useState(QUESTION_TIME_SECONDS);
  const timeoutQuestionRef = useRef('');
  const leavingRunRef = useRef('');

  const applyState = useCallback((next: AnimalQuizState) => {
    stateRef.current = next;
    setState(next);
    setServerSkew(new Date(next.server_time).getTime() - Date.now());
  }, []);

  const loadState = useCallback(async () => {
    try {
      const { data: auth } = await requireDb().auth.getSession();
      const userId = auth.session?.user.id;
      if (userId) {
        const sessions = await listOfflineSessions<OfflineQuizPayload, AnimalQuizState>(userId, 'animal-quiz');
        const local = sessions.find((item) => item.status !== 'synced' && item.state);
        if (local?.state) {
          // Upgrade older untimed saves once; existing deadlines survive reloads.
          const restoredState = local.state.status === 'playing' && !local.state.feedback
            && local.state.question && !local.state.question.deadline_at
            ? { ...local.state, question: {
              ...local.state.question, deadline_at: new Date(Date.now() + QUESTION_TIME_MS).toISOString(),
            } } : local.state;
          const restoredPayload = local.payload.index >= local.payload.questions.length && !local.payload.reusedPack
            ? { ...local.payload, reusedPack: true }
            : local.payload;
          const restored = { ...local, payload: restoredPayload, state: restoredState };
          offlineSessionRef.current = restored;
          setOfflineSession(restored);
          applyState(restoredState);
          if (restoredState !== local.state) await saveOfflineSession(restored);
          setOfflineStatus(local.status === 'completed'
            ? 'This finished quiz is saved on this device. Its rewards will be added to your account when you reconnect.'
            : 'This quiz is saved on this device. Its rewards will be added to your account when the run ends and you reconnect.');
          setError('');
          setLoading(false);
          return;
        }
      }
      applyState(await animalQuizState());
      setError('');
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [applyState]);

  const loadBoard = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const result = await loadMinigameWeekly('animalquiz');
      setLeaderboard(result.leaderboard.map((entry) => ({
        position: entry.position,
        username: entry.username,
        score: entry.score ?? entry.wins,
      })));
      setOwnPosition(result.own.position);
      setLeaderboardUpdatedAt(result.standings_updated_at ?? null);
      setWeek(weekLabel(result.week_start));
    } catch (e) {
      setError((current) => current || errText(e));
    }
  }, []);

  useEffect(() => {
    void Promise.all([loadState(), loadBoard()]);
  }, [loadState, loadBoard]);

  useEffect(() => {
    let interval: number | undefined;
    const start = () => {
      if (interval === undefined) interval = window.setInterval(() => void loadBoard(), BOARD_REFRESH_MS);
    };
    const stop = () => {
      if (interval !== undefined) { window.clearInterval(interval); interval = undefined; }
    };
    const visibility = () => {
      if (document.visibilityState === 'visible') { void loadBoard(); start(); }
      else stop();
    };
    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', visibility);
    return () => { stop(); document.removeEventListener('visibilitychange', visibility); };
  }, [loadBoard]);

  useEffect(() => {
    const question = state?.question;
    let current = true;
    setImageUrl(null);
    if (question?.art_path) {
      cardImageUrl(`${SHARED_ART_PREFIX}${question.art_path}`)
        .then((url) => { if (current) setImageUrl(url); })
        .catch(() => { if (current) setImageUrl(null); });
    }
    return () => { current = false; };
  }, [state?.question?.id, state?.question?.art_path]);

  const act = useCallback(async (action: () => Promise<AnimalQuizState>) => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const next = await action();
      applyState(next);
      return next;
    } catch (e) {
      setError(errText(e));
      return null;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [applyState]);

  const syncOffline = useCallback(async () => {
    const current = offlineSessionRef.current;
    if (!navigator.onLine || !current?.state || current.status === 'synced'
      || (current.status !== 'completed' && current.state.status !== 'ended')) return;
    try {
      let completion = (await listPendingOfflineCompletions<AnimalQuizOfflineResult>(current.userId))
        .find((item) => item.sessionId === current.id);
      if (!completion) {
        const requestId = current.payload.completion_request || crypto.randomUUID();
        const completed: OfflineQuizSession = {
          ...current,
          status: 'completed',
          payload: { ...current.payload, completion_request: requestId },
        };
        offlineSessionRef.current = completed;
        setOfflineSession(completed);
        await saveOfflineSession(completed);
        await queueOfflineCompletion({
          id: requestId, userId: current.userId, game: 'animal-quiz',
          sessionId: current.id, result: offlineQuizResult(current.payload), queuedAt: new Date().toISOString(),
        });
        completion = {
          id: requestId, userId: current.userId, game: 'animal-quiz',
          sessionId: current.id, result: offlineQuizResult(current.payload), queuedAt: new Date().toISOString(),
        };
      }
      const finalState = await animalQuizOfflineComplete(current.id, completion.id, completion.result);
      await markOfflineCompletionSynced(current.userId, completion.id, current.id, finalState);
      await removeSyncedOfflineCompletion(current.userId, completion.id);
      offlineSessionRef.current = null;
      setOfflineSession(null);
      setOfflineStatus('');
      applyState(finalState);
      refresh();
      void loadBoard();
    } catch {
      setOfflineStatus('This quiz and its answers are saved on this device. Rewards will be added to your account when you reconnect.');
    }
  }, [applyState, refresh, loadBoard]);

  useEffect(() => {
    const online = () => void syncOffline();
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [syncOffline]);

  useEffect(() => {
    if (offlineSession?.status === 'completed' || offlineSession?.state?.status === 'ended') {
      void syncOffline();
    }
  }, [offlineSession, syncOffline]);

  const finishOffline = useCallback(async (session: OfflineQuizSession, finalState: AnimalQuizState) => {
    const requestId = session.payload.completion_request || crypto.randomUUID();
    const completed: OfflineQuizSession = {
      ...session,
      status: 'completed',
      payload: { ...session.payload, completion_request: requestId },
      state: finalState,
    };
    offlineSessionRef.current = completed;
    setOfflineSession(completed);
    applyState(finalState);
    setOfflineStatus('Run complete and saved on this device. Rewards will be added to your account when you reconnect.');
    await saveOfflineSession(completed);
    await queueOfflineCompletion({
      id: requestId, userId: completed.userId, game: 'animal-quiz',
      sessionId: completed.id, result: offlineQuizResult(completed.payload), queuedAt: new Date().toISOString(),
    });
    if (navigator.onLine) await syncOffline();
  }, [applyState, syncOffline]);

  const answerOffline = useCallback(async (choiceId: string | null) => {
    const current = offlineSessionRef.current;
    const currentState = current?.state;
    const quizQuestion = current && offlineQuizQuestion(current.payload);
    if (!current || !currentState || !quizQuestion || currentState.status !== 'playing' || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError('');
    try {
      const deadline = currentState.question?.deadline_at;
      const selectedChoice = deadline && Date.now() >= new Date(deadline).getTime() ? null : choiceId;
      const isCorrect = selectedChoice !== null && selectedChoice === quizQuestion.correct_id;
      const score = currentState.score + (isCorrect ? 1 : 0);
      const previousProgress = offlineQuizProgress(current.payload);
      let wrongAnswers = previousProgress.wrongAnswers + (isCorrect ? 0 : 1);
      let correctStreak = isCorrect ? previousProgress.correctStreak + 1 : 0;
      let heartRestored = false;
      if (correctStreak >= 7) {
        correctStreak = 0;
        if (wrongAnswers > 0) {
          wrongAnswers -= 1;
          heartRestored = true;
        }
      }
      const bonus = isCorrect && score % 10 === 0 ? 10 : 0;
      const reward = isCorrect ? 2 + score + bonus : 0;
      const now = new Date().toISOString();
      const nextState: AnimalQuizState = {
        ...currentState,
        status: wrongAnswers >= 3 ? 'ended' : 'revealing',
        score,
        wrong_answers: wrongAnswers,
        best_score: Math.max(currentState.best_score, score),
        end_reason: wrongAnswers >= 3 ? 'three_strikes' : null,
          question: { ...quizQuestion, id: currentState.question?.id ?? quizQuestion.id, deadline_at: currentState.question?.deadline_at ?? null },
        feedback: {
          selected_id: selectedChoice,
          correct_id: quizQuestion.correct_id,
          is_correct: isCorrect,
          heart_restored: heartRestored,
          correct_name: quizQuestion.correct_name,
          timed_out: selectedChoice === null,
          receipt: {
            account_xp: reward, coins: reward, level_before: null, level_after: null,
            timeout: selectedChoice === null, milestone_bonus_xp: bonus, milestone_bonus_coins: bonus,
          },
        },
        server_time: now,
        run: currentState.run ? {
          ...currentState.run,
          status: wrongAnswers >= 3 ? 'ended' : 'revealing',
          score, wrong_answers: wrongAnswers,
          end_reason: wrongAnswers >= 3 ? 'three_strikes' : null,
        } : null,
      };
      const payload = recordOfflineQuizAnswer(current.payload, selectedChoice);
      const updated: OfflineQuizSession = {
        ...current,
        payload,
        state: nextState,
        status: wrongAnswers >= 3 ? 'completed' : 'active',
      };
      offlineSessionRef.current = updated;
      setOfflineSession(updated);
      applyState(nextState);
      await saveOfflineSession(updated);
      if (wrongAnswers >= 3) await finishOffline(updated, nextState);
    } catch (e) {
      setError(errText(e));
    } finally { busyRef.current = false; setBusy(false); }
  }, [applyState, finishOffline]);

  const advanceOffline = useCallback(async () => {
    const current = offlineSessionRef.current;
    if (!current?.state || current.state.status !== 'revealing' || busyRef.current) return;
    const nextIndex = current.payload.index + 1;
    let payload = current.payload;
    if (nextIndex >= payload.questions.length && !payload.reusedPack) {
      if (!navigator.onLine) {
        payload = { ...payload, reusedPack: true };
        setNeedsMoreQuestions(false);
        setQuestionPoolUnavailable(false);
        setOfflineStatus('You are offline. This run will continue using its saved question pack, so some questions may repeat. Reconnect and start a new run for fresh questions.');
      } else {
        busyRef.current = true;
        setBusy(true);
        setLoadingMoreQuestions(true);
        setNeedsMoreQuestions(false);
        setQuestionPoolUnavailable(false);
        setOfflineStatus('');
        try {
          const extension = await animalQuizOfflineExtend(current.id, payload.questions.length);
          if (extension.status === 'insufficient_pool') {
            setNeedsMoreQuestions(true);
            setQuestionPoolUnavailable(true);
            setOfflineStatus('There are not enough eligible animal artworks to build another fresh set right now. Your run and answers are saved. Continue with the saved questions, where some may repeat, or finish this run.');
            return;
          }
          if (extension.questions.length !== 20) throw new Error('The next question set was incomplete.');
          payload = { ...payload, questions: [...payload.questions, ...extension.questions] };
        } catch (extensionError) {
          setNeedsMoreQuestions(true);
          setQuestionPoolUnavailable(false);
          const serverMessage = extensionError instanceof AnimalQuizError
            && extensionError.message !== 'The game service could not process this action'
            ? `${extensionError.message} `
            : '';
          setOfflineStatus(navigator.onLine
            ? `${serverMessage}Could not load the next questions. Your run and answers are saved. Retry, or continue with saved questions if loading keeps failing.`
            : 'Connection lost before the next questions loaded. Your run and answers are saved. Reconnect to retry, or continue with saved questions.');
          return;
        } finally {
          busyRef.current = false;
          setBusy(false);
          setLoadingMoreQuestions(false);
        }
      }
    }
    const question = offlineQuizQuestion(payload, nextIndex);
    const now = new Date();
    const nextState: AnimalQuizState = {
      ...current.state, status: 'playing', question: {
        id: crypto.randomUUID(), options: question.options, art_path: question.art_path,
        art_seed: question.art_seed, element: question.element, species: question.species,
        deadline_at: new Date(now.getTime() + QUESTION_TIME_MS).toISOString(),
      },
      feedback: null, end_reason: null, server_time: now.toISOString(),
      run: current.state.run ? { ...current.state.run, status: 'playing', end_reason: null } : null,
    };
    const updated: OfflineQuizSession = {
      ...current, payload: { ...payload, index: nextIndex, pausedQuestionMs: undefined }, state: nextState,
    };
    try {
      await saveOfflineSession(updated);
    } catch {
      setNeedsMoreQuestions(true);
      setQuestionPoolUnavailable(false);
      setOfflineStatus('Could not save the next question on this device. Retry loading; your current score and answers are safe.');
      return;
    }
    offlineSessionRef.current = updated;
    setOfflineSession(updated);
    setNeedsMoreQuestions(false);
    setQuestionPoolUnavailable(false);
    if (navigator.onLine && !payload.reusedPack) setOfflineStatus('');
    applyState(nextState);
  }, [applyState]);

  const continueWithSavedQuestions = useCallback(async () => {
    const current = offlineSessionRef.current;
    if (!current?.state || current.state.status !== 'revealing' || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    let saved = false;
    try {
      const updated = { ...current, payload: { ...current.payload, reusedPack: true } };
      await saveOfflineSession(updated);
      offlineSessionRef.current = updated;
      setOfflineSession(updated);
      setNeedsMoreQuestions(false);
      setQuestionPoolUnavailable(false);
      setOfflineStatus('Continuing with your saved questions. Some may repeat.');
      saved = true;
    } catch (e) {
      setError(errText(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    if (saved) await advanceOffline();
  }, [advanceOffline]);

  useEffect(() => {
    const retryAtBoundary = () => {
      const current = offlineSessionRef.current;
      if (current?.state?.status === 'revealing'
        && current.payload.index + 1 >= current.payload.questions.length
        && !current.payload.reusedPack) void advanceOffline();
    };
    window.addEventListener('online', retryAtBoundary);
    return () => window.removeEventListener('online', retryAtBoundary);
  }, [advanceOffline]);

  const pause = useCallback(async () => {
    if (busyRef.current) return;
    const current = offlineSessionRef.current;
    if (!current?.state) { await act(animalQuizPause); return; }
    const deadline = current.state.question?.deadline_at;
    const pausedQuestionMs = deadline ? Math.max(0, Math.min(QUESTION_TIME_MS, new Date(deadline).getTime() - Date.now())) : QUESTION_TIME_MS;
    if (!current.state.feedback && pausedQuestionMs === 0) { await answerOffline(null); return; }
    const nextState: AnimalQuizState = {
      ...current.state, status: 'paused', server_time: new Date().toISOString(),
      run: current.state.run ? { ...current.state.run, status: 'paused' } : null,
    };
    const updated = { ...current, payload: { ...current.payload, pausedQuestionMs }, state: nextState };
    offlineSessionRef.current = updated; setOfflineSession(updated); applyState(nextState);
    await saveOfflineSession(updated);
  }, [act, applyState, answerOffline]);

  const resume = useCallback(async () => {
    if (busyRef.current) return;
    const current = offlineSessionRef.current;
    if (!current?.state) { await act(animalQuizResume); return; }
    const nextStatus = current.state.feedback ? 'revealing' : 'playing';
    const question = current.state.question && !current.state.feedback
      ? { ...current.state.question, deadline_at: new Date(Date.now() + Math.max(0, Math.min(QUESTION_TIME_MS, current.payload.pausedQuestionMs ?? QUESTION_TIME_MS))).toISOString() }
      : current.state.question;
    if (!current.state.feedback) timeoutQuestionRef.current = '';
    const nextState: AnimalQuizState = {
      ...current.state, status: nextStatus, question, server_time: new Date().toISOString(),
      run: current.state.run ? { ...current.state.run, status: nextStatus } : null,
    };
    const updated = { ...current, payload: { ...current.payload, pausedQuestionMs: undefined }, state: nextState };
    offlineSessionRef.current = updated; setOfflineSession(updated); applyState(nextState);
    await saveOfflineSession(updated);
  }, [act, applyState]);

  const start = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError('');
    setNeedsMoreQuestions(false);
    setQuestionPoolUnavailable(false);
    setLoadingMoreQuestions(false);
    setOfflineStatus('');
    try {
      if (offlineSessionRef.current) {
        await syncOffline();
        if (offlineSessionRef.current) throw new Error('Reconnect to submit your saved quiz before starting another run.');
      }
      if (!navigator.onLine) throw new Error('Connect once to prepare a rewarded offline quiz run.');
      try {
        const { data: auth } = await requireDb().auth.getSession();
        const userId = auth.session?.user.id;
        if (!userId) throw new Error('Sign in to play the Animal Art Quiz.');
        const pack: AnimalQuizOfflinePack = await animalQuizOfflinePrepare();
        if (pack.questions.length < INITIAL_QUESTION_PACK_SIZE) {
          throw new IncompleteAnimalQuizPackError(
            `Only ${pack.questions.length} questions were prepared. The quiz needs ${INITIAL_QUESTION_PACK_SIZE} before it can start.`,
          );
        }
        const first = pack.questions[0];
        if (!first) throw new Error('No quiz questions were available. Please try again.');
        const now = new Date();
        const initial: AnimalQuizState = {
          ...pack.state, status: 'playing', score: 0, wrong_answers: 0, end_reason: null, feedback: null,
          question: {
            id: first.id, options: first.options, art_path: first.art_path, art_seed: first.art_seed,
            element: first.element, species: first.species,
            deadline_at: new Date(now.getTime() + QUESTION_TIME_MS).toISOString(),
          },
          server_time: now.toISOString(),
        };
        const session: OfflineQuizSession = {
          id: pack.offline_session_id, userId, game: 'animal-quiz', mode: 'weekly',
          payload: { questions: pack.questions, answers: [], index: 0 },
          state: initial, status: 'active', createdAt: now.toISOString(), expiresAt: pack.expires_at,
        };
        await saveOfflineSession(session);
        offlineSessionRef.current = session; setOfflineSession(session); applyState(initial);
        setWeek(weekLabel(pack.state.run?.week_start));
        setOfflineStatus(`The first ${INITIAL_QUESTION_PACK_SIZE} questions were loaded before the timer started. More load in batches as you play; this pack is saved on your device.`);
        timeoutQuestionRef.current = '';
        return;
      } catch (offlineError) {
        if (!navigator.onLine || offlineError instanceof IncompleteAnimalQuizPackError
          || (offlineError instanceof AnimalQuizError && offlineError.status === 400
            && /not enough active animal cards/i.test(offlineError.message))) {
          throw offlineError;
        }
        const next = await animalQuizStart();
        applyState(next);
        setOfflineStatus('Offline play is not available for this quiz yet. You can keep playing online.');
        timeoutQuestionRef.current = '';
      }
    } catch (e) {
      setError(errText(e));
    } finally { busyRef.current = false; setBusy(false); }
  }, [applyState, syncOffline]);

  const choose = useCallback(async (choiceId: string) => {
    const current = stateRef.current;
    if (!current?.question || current.status !== 'playing' || current.feedback) return;
    if (offlineSessionRef.current) { await answerOffline(choiceId); return; }
    const next = await act(async () => {
      const result = await animalQuizAnswer(current.question!.id, choiceId);
      return result.feedback?.is_correct && result.wrong_answers < current.wrong_answers
        ? { ...result, feedback: { ...result.feedback, heart_restored: true } }
        : result;
    });
    if (next?.feedback?.receipt.account_xp) {
      const receipt = next.feedback.receipt;
      notify(`+${receipt.account_xp} account XP and +${receipt.coins} coins${receipt.milestone_bonus_coins ? ' · 10-answer bonus included!' : ''}`, 'success');
      refresh();
    }
  }, [act, answerOffline, notify, refresh]);

  const submitTimeout = useCallback(async () => {
    const current = stateRef.current;
    const question = current?.question;
    if (!question || current?.status !== 'playing' || current.feedback || busyRef.current
      || timeoutQuestionRef.current === question.id) return;
    timeoutQuestionRef.current = question.id;
    if (offlineSessionRef.current) { await answerOffline(null); return; }
    await act(() => animalQuizAnswer(question.id, null));
  }, [act, answerOffline]);

  useEffect(() => {
    const question = state?.question;
    if (state?.status !== 'playing' || state.feedback || !question?.deadline_at) return;
    const deadline = new Date(question.deadline_at).getTime();
    const tick = () => {
      const remaining = Math.max(0, Math.min(QUESTION_TIME_SECONDS, (deadline - (Date.now() + (offlineSession ? 0 : serverSkew))) / 1000));
      setSecondsRemaining(remaining);
      if (remaining === 0) void submitTimeout();
    };
    tick();
    const interval = window.setInterval(tick, 100);
    return () => window.clearInterval(interval);
  }, [offlineSession, state?.status, state?.question?.id, state?.question?.deadline_at, state?.feedback, serverSkew, submitTimeout]);

  useEffect(() => {
    if (state?.status !== 'revealing' || !state.feedback || state.end_reason) return;
    const delay = state.feedback.is_correct ? 950 : 1_450;
    const timer = window.setTimeout(() => {
      if (offlineSessionRef.current) void advanceOffline();
      else void act(animalQuizNext);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [state?.status, state?.feedback?.correct_id, state?.end_reason, act, advanceOffline]);

  const leaveActiveRun = useCallback(async () => {
    if (offlineSessionRef.current) return;
    const current = stateRef.current;
    if (!current?.run || !['playing', 'revealing'].includes(current.status)) return;
    if (leavingRunRef.current === current.run.id) return;
    leavingRunRef.current = current.run.id;
    try { applyState(await animalQuizLeave()); } catch { /* The navigation should still complete. */ }
  }, [applyState]);

  useEffect(() => {
    const leaveBeacon = () => {
      if (offlineSessionRef.current) return;
      const current = stateRef.current;
      if (!current?.run || !['playing', 'revealing'].includes(current.status)
        || leavingRunRef.current === current.run.id) return;
      leavingRunRef.current = current.run.id;
      void animalQuizLeaveBeacon();
    };
    const visibility = () => { if (document.visibilityState === 'hidden') leaveBeacon(); };
    const leavingLink = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a');
      if (!anchor || anchor.target === '_blank' || event.defaultPrevented || event.button !== 0
        || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
      try {
        const destination = new URL(href, window.location.href);
        if (destination.origin === window.location.origin
          && destination.pathname.replace(/\/+$/, '').endsWith('/minigames/animal-quiz')) return;
      } catch { return; }
      leaveBeacon();
    };
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('click', leavingLink, true);
    window.addEventListener('pagehide', leaveBeacon);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('click', leavingLink, true);
      window.removeEventListener('pagehide', leaveBeacon);
    };
  }, []);

  const onExit = useCallback(async () => {
    const local = offlineSessionRef.current;
    if (local?.state && local.status !== 'completed') {
      const reason = local.state.wrong_answers >= 3 ? 'three_strikes' : 'offline_complete';
      const ended: AnimalQuizState = {
        ...local.state,
        status: 'ended',
        end_reason: reason,
        feedback: null,
        server_time: new Date().toISOString(),
        run: local.state.run ? { ...local.state.run, status: 'ended', end_reason: reason } : null,
      };
      await finishOffline(local, ended);
    } else if (!local) {
      await leaveActiveRun();
    }
    navigate('/minigames');
  }, [finishOffline, leaveActiveRun, navigate]);

  const question = state?.question;
  const screenStatus = state?.status === 'revealing' ? 'playing' : state?.status ?? 'ready';
  return <>
    <AnimalArtQuizScreen
    untimed={false}
    status={screenStatus}
    question={question ? {
      id: question.id,
      imageUrl,
      artSeed: question.art_seed,
      element: question.element,
      species: question.species,
      options: question.options,
    } : null}
    feedback={state?.feedback ? {
      selectedId: state.feedback.selected_id,
      correctId: state.feedback.correct_id,
      isCorrect: state.feedback.is_correct,
      heartRestored: Boolean(state.feedback.heart_restored),
      correctName: state.feedback.correct_name,
      accountXp: state.feedback.receipt.account_xp,
      coins: state.feedback.receipt.coins,
      milestoneBonus: Boolean(state.feedback.receipt.milestone_bonus_coins),
    } : null}
    score={state?.score ?? 0}
    wrongAnswers={state?.wrong_answers ?? 0}
    bestScore={state?.best_score ?? 0}
    secondsRemaining={secondsRemaining}
    endReason={state?.end_reason ?? null}
    offlineStatus={offlineStatus}
    loadingMoreQuestions={loadingMoreQuestions}
    needsMoreQuestions={needsMoreQuestions}
    questionPoolUnavailable={questionPoolUnavailable}
    leaderboard={leaderboard}
    ownPosition={ownPosition}
    leaderboardUpdatedAt={leaderboardUpdatedAt}
    weekLabel={week || 'This Eastern week'}
    loading={loading}
    busy={busy}
    error={error}
    onStart={() => void start()}
    onAnswer={(choiceId) => void choose(choiceId)}
    onPause={() => { if (!state?.feedback) void pause(); }}
    onResume={() => void resume()}
    onRestart={() => void start()}
    onExit={() => void onExit()}
    onRetryLoadMore={() => void advanceOffline()}
    onContinueWithSavedQuestions={() => void continueWithSavedQuestions()}
    onRefreshLeaderboard={() => void loadBoard()}
    />
    {state?.status === 'ended'
      && ['three_strikes', 'offline_complete'].includes(state.end_reason ?? '')
      && state.run?.id
      && <MinigameTreasureBonus game="animal_quiz" id={state.run.id} refresh={refresh} />}
  </>;
}
