import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { playerErrorMessage } from '@/lib/player-message';
import { useLocation } from "wouter";
import { BibleTriviaScreen, type BibleTriviaFeedback as ScreenFeedback } from "@/components/bible-trivia-screen";
import { MinigameTreasureBonus } from "@/components/minigame-treasure-bonus";
import {
  bibleTriviaAnswer,
  bibleTriviaLeave,
  bibleTriviaLeaveBeacon,
  bibleTriviaNext,
  bibleTriviaOfflineComplete,
  bibleTriviaOfflinePrepare,
  bibleTriviaPause,
  bibleTriviaResume,
  bibleTriviaStart,
  bibleTriviaState,
  type BibleTriviaOfflinePack,
  type BibleTriviaOfflineSummary,
  type BibleTriviaCosmeticReward,
  type BibleTriviaState,
} from "@/lib/bible-trivia-db";
import {
  listOfflineSessions,
  listPendingOfflineCompletions,
  markOfflineCompletionSynced,
  queueOfflineCompletion,
  removeSyncedOfflineCompletion,
  saveOfflineSession,
  type OfflineSession,
} from "@/lib/offline-minigame-store";
import { partitionBibleTriviaOutbox, startAfterPendingBibleTriviaSync } from "@/lib/bible-trivia-offline-sync";
import { singleFlightByKey } from "@/lib/single-flight";
import { loadMinigameWeekly } from "@/lib/minigame-weekly-db";

type Notify = (text: string, tone?: "error" | "success") => void;
type LocalFeedback = ScreenFeedback;
type LocalProgress = {
  status: "playing" | "paused" | "ended";
  answeredCount: number;
  score: number;
  misses: number;
  correctStreak: number;
  currentIndex: number;
  wrongAnswers: BibleTriviaOfflineSummary["wrong_answers"];
  feedback: LocalFeedback | null;
  questionStartedAt: number;
  pausedRemainingMs: number;
  endReason: string | null;
};
type LocalSession = OfflineSession<BibleTriviaOfflinePack, LocalProgress>;
type Props = { userId: string; refresh: () => void; notify: Notify };

const QUESTION_TIME_MS = 30_000;
const BOARD_REFRESH_MS = 60_000;
const SET_ORDER = [
  "normal-genesis", "normal-exodus", "normal-jesus", "normal-israel", "normal-church",
  "genesis", "exodus", "kingdom", "wisdom", "gospels", "church",
  "tf-genesis", "tf-exodus", "tf-kingdom", "tf-wisdom", "tf-gospels", "tf-church",
  "who-ot", "who-jesus", "who-church",
];
const errorText = playerErrorMessage;

function weekLabel(weekStart?: string) {
  if (!weekStart) return "This Eastern week";
  const start = new Date(`${weekStart}T12:00:00Z`);
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const format = (value: Date) => value.toLocaleDateString(undefined, {
    month: "short", day: "numeric", timeZone: "America/New_York",
  });
  return `Eastern week · ${format(start)}–${format(end)}`;
}

function initialProgress(carry?: Pick<BibleTriviaState, "score" | "wrong_answers" | "correct_streak">): LocalProgress {
  return {
    status: "playing", answeredCount: 0, score: carry?.score ?? 0,
    misses: carry?.wrong_answers ?? 0, correctStreak: carry?.correct_streak ?? 0,
    currentIndex: 0, wrongAnswers: [], feedback: null, questionStartedAt: Date.now(),
    pausedRemainingMs: QUESTION_TIME_MS, endReason: null,
  };
}

export function BibleTriviaPage({ userId, refresh, notify }: Props) {
  const [, navigate] = useLocation();
  const [serverState, setServerState] = useState<BibleTriviaState | null>(null);
  const [offlineSession, setOfflineSession] = useState<LocalSession | null>(null);
  const localRef = useRef<LocalSession | null>(null);
  const stateRef = useRef<BibleTriviaState | null>(null);
  const syncFlightsRef = useRef(new Map<string, Promise<boolean>>());
  const busyRef = useRef(false);
  const timeoutQuestionRef = useRef("");
  const settlingRef = useRef("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [offlineStatus, setOfflineStatus] = useState("");
  const [selectedSet, setSelectedSet] = useState<string | null>(null);
  const [dismissedCosmeticRewardId, setDismissedCosmeticRewardId] = useState<string | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState(30);
  const [serverSkew, setServerSkew] = useState(0);
  const [leaderboard, setLeaderboard] = useState<{ position: number; username: string; score: number }[]>([]);
  const [ownRank, setOwnRank] = useState<number | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [week, setWeek] = useState("This Eastern week");

  const applyState = useCallback((next: BibleTriviaState) => {
    stateRef.current = next;
    setServerState(next);
    setServerSkew(Date.parse(next.server_time) - Date.now());
    setSelectedSet((current) => current ?? next.selected_set
      ?? next.sets.find((set) => set.id.startsWith("normal-") && !set.completed)?.id
      ?? next.sets.find((set) => !set.completed)?.id
      ?? null);
  }, []);

  const setLocalSession = useCallback((next: LocalSession | null) => {
    localRef.current = next;
    setOfflineSession(next);
  }, []);

  const syncPending = useCallback(() => {
    if (!navigator.onLine) return Promise.resolve(false);
    return singleFlightByKey(syncFlightsRef.current, userId, async () => {
      const outbox = await listPendingOfflineCompletions<BibleTriviaOfflineSummary>(userId);
      const { synced, pending } = partitionBibleTriviaOutbox(outbox);
      for (const completion of synced) {
        await removeSyncedOfflineCompletion(userId, completion.id);
      }
      let syncedAny = false;
      let rejectedCompletion: unknown;
      for (const completion of pending) {
        try {
          const result = await bibleTriviaOfflineComplete(completion.sessionId, completion.id, completion.result);
          await markOfflineCompletionSynced(userId, completion.id, completion.sessionId, result);
          await removeSyncedOfflineCompletion(userId, completion.id);
          syncedAny = true;
        } catch (error) {
          const isRejectedResult = !!error && typeof error === "object"
            && "status" in error && error.status === 400;
          if (!isRejectedResult) throw error;
          rejectedCompletion ??= error;
        }
      }
      if (syncedAny) refresh();
      if (rejectedCompletion) throw rejectedCompletion;
      return syncedAny;
    });
  }, [refresh, userId]);

  const loadState = useCallback(async () => {
    setLoading(true);
    let syncedAny = false;
    try {
      if (navigator.onLine) {
        try { syncedAny = await syncPending(); } catch { /* The pending result remains in IndexedDB and retries on reconnect. */ }
      }
      const sessions = await listOfflineSessions<BibleTriviaOfflinePack, LocalProgress>(userId, "bible-trivia");
      const local = sessions
        .filter((session) => session.status !== "synced" && session.state && session.payload?.questions?.length)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
      if (local?.state) {
        setLocalSession(local);
        setSelectedSet(local.payload.state.selected_set);
        setOfflineStatus(local.status === "completed"
          ? "This completed run is saved on this device. Rewards will be added to your account when you reconnect."
          : "This run is saved on this device. Its results will be added to your account when you finish and reconnect.");
        if (navigator.onLine) {
          try { applyState(await bibleTriviaState()); } catch { /* The prepared local run remains playable. */ }
        }
        setError("");
        return;
      }
      const next = await bibleTriviaState();
      applyState(next);
      setOfflineStatus(syncedAny ? "Your saved Bible Trivia result was synced." : "");
      setError("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [applyState, setLocalSession, syncPending, userId]);

  const loadBoard = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const result = await loadMinigameWeekly("bibletrivia");
      setLeaderboard(result.leaderboard.map((entry) => ({
        position: entry.position, username: entry.username, score: entry.score ?? entry.wins,
      })));
      setOwnRank(result.own.position);
      setUpdatedAt(result.standings_updated_at ?? null);
      setWeek(weekLabel(result.week_start));
    } catch (e) {
      setError((current) => current || errorText(e));
    }
  }, []);

  useEffect(() => {
    void Promise.all([loadState(), loadBoard()]);
  }, [loadBoard, loadState]);

  useEffect(() => {
    const online = () => {
      void syncPending().then(() => loadState()).catch(() => setOfflineStatus("Your saved result will be added to your account when you reconnect."));
      void loadBoard();
    };
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [loadBoard, loadState, syncPending]);

  useEffect(() => {
    let timer: number | undefined;
    const start = () => {
      if (timer === undefined) timer = window.setInterval(() => {
        if (document.visibilityState === "visible") void loadBoard();
      }, BOARD_REFRESH_MS);
    };
    const stop = () => {
      if (timer !== undefined) { window.clearInterval(timer); timer = undefined; }
    };
    const visibility = () => document.visibilityState === "visible" ? start() : stop();
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", visibility);
    return () => { stop(); document.removeEventListener("visibilitychange", visibility); };
  }, [loadBoard]);

  const localProgress = offlineSession?.state ?? null;
  const localQuestion = localProgress && offlineSession?.payload.questions[localProgress.currentIndex];
  const currentQuestion = localProgress?.status === "playing" ? localQuestion ?? null : serverState?.question ?? null;
  const status = localProgress?.status ?? (serverState?.status === "revealing" ? "playing" : serverState?.status) ?? "ready";
  const score = localProgress?.score ?? serverState?.score ?? 0;
  const misses = localProgress?.misses ?? serverState?.wrong_answers ?? 0;
  const correctStreak = localProgress?.correctStreak ?? serverState?.correct_streak ?? 0;
  const currentSetId = offlineSession?.payload.state.selected_set ?? serverState?.selected_set ?? selectedSet;
  const sets = useMemo(() => serverState?.sets.map((set) => ({
    ...set,
    answered: Math.min(120, set.answered + (offlineSession?.payload.state.selected_set === set.id
      ? offlineSession.state?.answeredCount ?? 0
      : 0)),
    completed: set.completed || (offlineSession?.payload.state.selected_set === set.id
      && (offlineSession.state?.answeredCount ?? 0) + set.answered >= 120),
  })).sort((a, b) => SET_ORDER.indexOf(a.id) - SET_ORDER.indexOf(b.id)) ?? [], [offlineSession, serverState]);
  const currentSet = sets.find((set) => set.id === currentSetId) ?? null;
  const selectedSetProgress = localProgress?.answeredCount ?? currentSet?.answered ?? 0;
  const localFeedback = localProgress?.feedback ?? null;
  const serverFeedback = serverState?.feedback;
  const feedback = localFeedback ?? (serverFeedback ? {
    selectedId: serverFeedback.selected_id,
    correctId: serverFeedback.correct_id,
    correctAnswer: serverFeedback.correct_answer,
    reference: serverFeedback.reference,
    explanation: serverFeedback.explanation,
    isCorrect: serverFeedback.is_correct,
    heartRestored: serverFeedback.heart_restored,
    accountXp: serverFeedback.receipt.account_xp ?? 0,
    coins: serverFeedback.receipt.coins ?? 0,
    milestoneBonus: (serverFeedback.receipt.milestone_bonus_xp ?? 0) > 0,
    completionReward: serverFeedback.receipt.completion_reward ?? null,
  } : null);
  const completionReward: BibleTriviaCosmeticReward | null =
    feedback?.completionReward && feedback.completionReward.id !== dismissedCosmeticRewardId
      ? feedback.completionReward
      : null;
  const displayedQuestion = currentQuestion ? {
    id: currentQuestion.id,
    prompt: currentQuestion.prompt,
    options: currentQuestion.options,
  } : null;

  const persistLocal = useCallback(async (next: LocalSession) => {
    await saveOfflineSession(next);
    setLocalSession(next);
  }, [setLocalSession]);

  const submitLocalResult = useCallback(async (session: LocalSession) => {
    if (session.state?.status !== "ended" || settlingRef.current === session.id) return;
    settlingRef.current = session.id;
    const summary: BibleTriviaOfflineSummary = {
      version: 1,
      answered_count: session.state.answeredCount,
      wrong_answers: session.state.wrongAnswers,
    };
    try {
      await queueOfflineCompletion({
        // Keep the request ID stable across reloads and tabs. The server uses
        // this ID to return the original receipt instead of settling twice.
        id: session.id,
        userId,
        game: "bible-trivia",
        sessionId: session.id,
        result: summary,
        queuedAt: new Date().toISOString(),
      });
      const next = { ...session, status: "completed" as const };
      await saveOfflineSession(next);
      setLocalSession(next);
      if (navigator.onLine) {
        await syncPending();
        let stillPending = (await listPendingOfflineCompletions<BibleTriviaOfflineSummary>(userId))
          .some((completion) => completion.game === "bible-trivia"
            && completion.sessionId === session.id && !completion.receipt);
        if (stillPending) {
          // A sync already in progress may have taken its queue snapshot before
          // this completion was added. Retry after that shared sync finishes.
          await syncPending();
          stillPending = (await listPendingOfflineCompletions<BibleTriviaOfflineSummary>(userId))
            .some((completion) => completion.game === "bible-trivia"
              && completion.sessionId === session.id && !completion.receipt);
        }
        setOfflineStatus(stillPending
          ? "Run saved on this device. Rewards will be added to your account when syncing finishes."
          : "Run rewards have been added to your account.");
        if (!stillPending) {
          const latest = await bibleTriviaState();
          if (localRef.current?.id === session.id) {
            const current = localRef.current;
            const reward = latest.feedback?.receipt.completion_reward ?? null;
            if (current.state?.feedback) {
              const updated = {
                ...current,
                state: {
                  ...current.state,
                  feedback: { ...current.state.feedback, completionReward: reward },
                },
              };
              await saveOfflineSession(updated);
              setLocalSession(updated);
            }
            applyState(latest);
          }
        }
      } else {
        setOfflineStatus("Run saved offline. Rewards will be added to your account when you reconnect.");
      }
    } catch {
      setOfflineStatus("Run saved on this device. Rewards will be added to your account when you reconnect.");
    } finally {
      settlingRef.current = "";
    }
  }, [applyState, setLocalSession, syncPending, userId]);

  const startLocalRun = useCallback(async (setId: string) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      if (!navigator.onLine) throw new Error("Connect to the internet once to download this set for offline play.");
      const syncResult = await startAfterPendingBibleTriviaSync(
        syncPending,
        () => bibleTriviaStart(setId),
      );
      if (syncResult.mode === "online") {
        setLocalSession(null);
        applyState(syncResult.state);
        setSelectedSet(syncResult.state.selected_set ?? setId);
        setOfflineStatus("A saved result could not sync yet. It remains saved on this device; this run is continuing online.");
        return;
      }
      const pack = await bibleTriviaOfflinePrepare(setId);
      const local: LocalSession = {
        id: pack.offline_session_id,
        userId,
        game: "bible-trivia",
        mode: "set",
        payload: pack,
        state: initialProgress(pack.state),
        status: "active",
        createdAt: new Date().toISOString(),
        expiresAt: pack.expires_at,
      };
      await saveOfflineSession(local);
      setLocalSession(local);
      applyState(pack.state);
      setSelectedSet(setId);
      setOfflineStatus("Ready to play offline: this entire set is saved on your device. Rewards will be added to your account when you reconnect.");
    } catch (e) {
      setError(errorText(e));
      notify(errorText(e), "error");
    } finally {
      busyRef.current = false; setBusy(false);
    }
  }, [applyState, notify, setLocalSession, syncPending, userId]);

  const answer = useCallback(async (choiceId: string | null) => {
    if (busyRef.current) return;
    const local = localRef.current;
    if (local?.state?.status === "playing") {
      const question = local.payload.questions[local.state.currentIndex];
      if (!question) return;
      busyRef.current = true;
      setBusy(true);
      const progress = local.state;
      const correct = choiceId !== null && choiceId === question.correct_id;
      let nextScore = progress.score + (correct ? 1 : 0);
      let streak = correct ? progress.correctStreak + 1 : 0;
      let nextMisses = correct ? progress.misses : Math.min(3, progress.misses + 1);
      let heartRestored = false;
      if (streak >= 7) {
        if (nextMisses > 0) { nextMisses -= 1; heartRestored = true; }
        streak = 0;
      }
      const milestoneBonus = correct && nextScore % 10 === 0;
      const reward = correct ? 2 + nextScore + (milestoneBonus ? 10 : 0) : 0;
      const answerCount = progress.answeredCount + 1;
      const wrongAnswers = correct ? progress.wrongAnswers : [
        ...progress.wrongAnswers,
        { turn: answerCount, question_id: question.question_id, choice_id: choiceId },
      ];
      const feedbackValue: LocalFeedback = {
        selectedId: choiceId,
        correctId: question.correct_id,
        correctAnswer: question.correct_answer,
        reference: question.reference,
        explanation: question.explanation,
        isCorrect: correct,
        heartRestored,
        accountXp: reward,
        coins: reward,
        milestoneBonus,
      };
      const endReason = nextMisses >= 3 ? "three_strikes"
        : answerCount >= local.payload.questions.length ? "set_complete" : null;
      const updated: LocalSession = {
        ...local,
        state: {
          ...progress,
          status: endReason ? "ended" : "playing",
          answeredCount: answerCount,
          score: nextScore,
          misses: nextMisses,
          correctStreak: streak,
          wrongAnswers,
          feedback: feedbackValue,
          endReason,
        },
      };
      try {
        await persistLocal(updated);
        if (endReason) void submitLocalResult(updated);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
      return;
    }
    const live = stateRef.current;
    if (!live?.question || live.status !== "playing") return;
    busyRef.current = true; setBusy(true);
    try {
      applyState(await bibleTriviaAnswer(live.question.id, choiceId));
      if (choiceId !== null) refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      busyRef.current = false; setBusy(false);
    }
  }, [applyState, persistLocal, refresh, submitLocalResult]);

  useEffect(() => {
    if (!localProgress || localProgress.status !== "playing" || localProgress.feedback) return;
    const tick = () => {
      const remaining = Math.max(0, localProgress.questionStartedAt + QUESTION_TIME_MS - Date.now());
      setSecondsRemaining(remaining / 1000);
      if (remaining <= 0) void answer(null);
    };
    tick();
    const interval = window.setInterval(tick, 150);
    return () => window.clearInterval(interval);
  }, [answer, localProgress]);

  useEffect(() => {
    if (offlineSession?.status === "active" && offlineSession.state?.status === "ended") {
      void submitLocalResult(offlineSession);
    }
  }, [offlineSession, submitLocalResult]);

  useEffect(() => {
    if (!serverState?.question || serverState.status !== "playing" || localProgress) return;
    const key = serverState.question.id;
    const deadline = serverState.question.deadline_at ? Date.parse(serverState.question.deadline_at) : Date.now() + QUESTION_TIME_MS;
    const tick = () => {
      const remaining = Math.max(0, deadline - (Date.now() + serverSkew));
      setSecondsRemaining(remaining / 1000);
      if (remaining <= 0 && timeoutQuestionRef.current !== key) {
        timeoutQuestionRef.current = key;
        void answer(null);
      }
    };
    timeoutQuestionRef.current = "";
    tick();
    const interval = window.setInterval(tick, 150);
    return () => window.clearInterval(interval);
  }, [answer, localProgress, serverSkew, serverState]);

  const pause = useCallback(async () => {
    const local = localRef.current;
    if (local?.state?.status === "playing") {
      const remaining = Math.max(0, local.state.questionStartedAt + QUESTION_TIME_MS - Date.now());
      await persistLocal({
        ...local,
        state: { ...local.state, status: "paused", pausedRemainingMs: remaining },
      });
      return;
    }
    try { applyState(await bibleTriviaPause()); } catch (e) { setError(errorText(e)); }
  }, [applyState, persistLocal]);

  const resume = useCallback(async () => {
    const local = localRef.current;
    if (local?.state?.status === "paused") {
      const remaining = Math.max(0, local.state.pausedRemainingMs);
      await persistLocal({
        ...local,
        state: { ...local.state, status: "playing", questionStartedAt: Date.now() - (QUESTION_TIME_MS - remaining) },
      });
      return;
    }
    try { applyState(await bibleTriviaResume()); } catch (e) { setError(errorText(e)); }
  }, [applyState, persistLocal]);

  const next = useCallback(async () => {
    if (busyRef.current) return;
    const local = localRef.current;
    if (local?.state?.status === "playing" && local.state.feedback) {
      busyRef.current = true;
      setBusy(true);
      try {
        await persistLocal({
          ...local,
          state: {
            ...local.state,
            currentIndex: local.state.currentIndex + 1,
            feedback: null,
            questionStartedAt: Date.now(),
            pausedRemainingMs: QUESTION_TIME_MS,
          },
        });
        setSecondsRemaining(30);
        setError("");
      } catch (e) {
        setError(errorText(e));
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
      return;
    }
    if (stateRef.current?.status !== "revealing") return;
    busyRef.current = true; setBusy(true);
    try {
      applyState(await bibleTriviaNext());
    } catch (e) {
      setError(errorText(e));
    } finally {
      busyRef.current = false; setBusy(false);
    }
  }, [applyState, persistLocal]);

  const exit = useCallback(async () => {
    if (status === "ended") {
      const previous = stateRef.current;
      if (previous) {
        const canContinue = previous.end_reason === "set_complete" && previous.wrong_answers < 3;
        const ready: BibleTriviaState = {
          ...previous, status: "ready", selected_set: null, question: null, feedback: null,
          score: canContinue ? previous.score : 0,
          wrong_answers: canContinue ? previous.wrong_answers : 0,
          correct_streak: canContinue ? previous.correct_streak : 0,
          end_reason: canContinue ? "set_complete" : null,
        };
        stateRef.current = ready;
        setServerState(ready);
      }
      setLocalSession(null);
      setSelectedSet(null);
      setError("");
      setOfflineStatus("");
      return;
    }
    if (!localRef.current && serverState?.status !== "ready" && serverState?.status !== "ended") {
      try { applyState(await bibleTriviaLeave()); } catch { /* The last server run remains authoritative if navigation loses connectivity. */ }
    }
    navigate("/minigames");
  }, [applyState, navigate, serverState?.status, setLocalSession, status]);

  useEffect(() => {
    const onPageHide = () => {
      if (!localRef.current && stateRef.current?.status === "playing") void bibleTriviaLeaveBeacon();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, []);

  const endReason = localProgress?.endReason ?? serverState?.end_reason ?? null;
  const displayEndReason = endReason === "three_strikes" ? "Three misses ended the run."
    : endReason === "set_complete" ? "You answered all 120 questions in this set. Replay it any time; every correct answer earns rewards."
      : endReason === "offline_complete" ? "Your offline run is complete. Choose the set again to continue where you left off."
        : endReason === "week_closed" ? "This weekly run closed when the new Eastern week began."
          : endReason === "browser_left" ? "This run ended when you left the game."
            : endReason;
  const canContinueSetStreak = serverState?.status === "ready"
    && serverState.end_reason === "set_complete" && serverState.wrong_answers < 3;

  return (
    <>
    <BibleTriviaScreen
      sets={sets}
      status={status}
      currentSet={currentSet}
      selectedSet={currentSetId ?? selectedSet}
      selectedSetProgress={selectedSetProgress}
      question={displayedQuestion}
      feedback={feedback}
      completionReward={completionReward}
      score={score}
      misses={misses}
      correctStreak={correctStreak}
      bestScore={Math.max(serverState?.best_score ?? 0, score)}
      secondsRemaining={secondsRemaining}
      offlineStatus={offlineStatus}
      loading={loading}
      busy={busy}
      error={error}
      endReason={displayEndReason}
      canContinueSetStreak={canContinueSetStreak}
      weekLabel={week}
      leaderboard={leaderboard}
      ownRank={ownRank}
      updatedAt={updatedAt}
      onSelectSet={setSelectedSet}
      onStart={() => void startLocalRun(selectedSet || "")}
      onAnswer={(choiceId) => void answer(choiceId)}
      onPause={() => void pause()}
      onResume={() => void resume()}
      onRestart={() => void startLocalRun(currentSetId || selectedSet || "")}
      onNext={() => void next()}
      onExit={() => void exit()}
      onRefreshLeaderboard={() => void loadBoard()}
      onDismissCompletionReward={() => {
        if (completionReward) setDismissedCosmeticRewardId(completionReward.id);
      }}
    />
    {serverState?.status === 'ended'
      && ['three_strikes', 'set_complete', 'offline_complete'].includes(serverState.end_reason ?? '')
      && serverState.run?.id
      && <MinigameTreasureBonus game="bible_trivia" id={serverState.run.id} refresh={refresh} />}
    </>
  );
}

export default BibleTriviaPage;
