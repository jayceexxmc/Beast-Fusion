import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Link } from "wouter";
import { ArrowLeft, BookOpen, Check, Clock3, Coins, Delete, Dices, LoaderCircle, RotateCcw, Sparkles, Trophy } from "lucide-react";
import type { WordRushEntry, WordRushGridSize, WordRushRewardBreakdown } from "@workspace/game-engines/word-rush";
import { GameFullscreen } from "@/components/game-fullscreen";
import { MinigameTreasureBonus } from "@/components/minigame-treasure-bonus";
import {
  calculateWordRushReward,
  findAllWordRushWords,
  isWordRushDictionaryWord,
  WORD_RUSH_DURATIONS,
  wordRushIndexesAreAdjacent,
  wordRushLengthCoins,
} from "@workspace/game-engines/word-rush";
import { advanceWordRushBoard, finishWordRushRound, refreshWordRushBoard, startWordRushRound } from "@/lib/word-rush-db";
import type { WordRushReward, WordRushRound } from "@workspace/api-client-react";
import "./word-rush.css";

type Notify = (text: string, tone?: "error" | "success") => void;
type Props = { userId: string; refresh: () => void | Promise<void>; notify: Notify };
type RoundRecord = { round_id: string; grid_size: WordRushGridSize; date: string; score: number; words: number; coins: number; longest_word: string };
type Stats = {
  best_by_grid: Record<"4" | "5" | "6", number>;
  total_rounds: number;
  total_words: number;
  lifetime_coins: number;
  longest_word: string;
  history: RoundRecord[];
  settled_round_ids: string[];
};
type ActiveRound = {
  round: WordRushRound;
  entries: WordRushEntry[];
  completed_words: string[];
  cleared_board_count: number;
  pending_advance_request_id: string | null;
  manual_refresh_used: boolean;
  pending_refresh_request_id: string | null;
  draft_path: number[];
  finish_request_id: string;
};
type LastResult = WordRushReward & { new_personal_best?: boolean };
type LocalData = { stats: Stats; active: ActiveRound | null; last_result: LastResult | null; preferred_grid_size: WordRushGridSize | null };

const STORAGE_PREFIX = "beast-fusion-word-rush-v1:";
const WORD_RUSH_GRID_SIZE: WordRushGridSize = 6;
const blankStats = (): Stats => ({
  best_by_grid: { "4": 0, "5": 0, "6": 0 },
  total_rounds: 0,
  total_words: 0,
  lifetime_coins: 0,
  longest_word: "",
  history: [],
  settled_round_ids: [],
});
const blankData = (): LocalData => ({ stats: blankStats(), active: null, last_result: null, preferred_grid_size: null });

function readLocalData(userId: string): LocalData {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return blankData();
    const parsed = JSON.parse(raw) as Partial<LocalData>;
    const stats = parsed.stats as Partial<Stats> | undefined;
    const savedActive = parsed.active as (Partial<ActiveRound> & { round: WordRushRound; entries: WordRushEntry[] }) | null | undefined;
    return {
      stats: {
        ...blankStats(),
        ...stats,
        best_by_grid: { ...blankStats().best_by_grid, ...stats?.best_by_grid },
        history: Array.isArray(stats?.history) ? stats.history.slice(0, 20) : [],
        settled_round_ids: Array.isArray(stats?.settled_round_ids) ? stats.settled_round_ids.slice(0, 50) : [],
      },
      active: savedActive ? {
        ...savedActive,
        completed_words: Array.isArray(savedActive.completed_words) ? savedActive.completed_words : [],
        cleared_board_count: Number.isInteger(savedActive.cleared_board_count) ? savedActive.cleared_board_count! : 0,
        pending_advance_request_id: typeof savedActive.pending_advance_request_id === "string" ? savedActive.pending_advance_request_id : null,
        manual_refresh_used: savedActive.manual_refresh_used === true,
        pending_refresh_request_id: typeof savedActive.pending_refresh_request_id === "string" ? savedActive.pending_refresh_request_id : null,
        draft_path: Array.isArray(savedActive.draft_path) ? savedActive.draft_path : [],
      } as ActiveRound : null,
      last_result: parsed.last_result ?? null,
      preferred_grid_size: parsed.preferred_grid_size === 4 || parsed.preferred_grid_size === 5 || parsed.preferred_grid_size === 6
        ? parsed.preferred_grid_size
        : null,
    };
  } catch {
    return blankData();
  }
}

function secondsRemaining(round: WordRushRound, now: number): number {
  const deadline = new Date(round.started_at).getTime() + round.duration_seconds * 1000;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

function formatTime(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function addTileToPath(path: number[], index: number, size: WordRushGridSize): number[] {
  const existingAt = path.indexOf(index);
  if (existingAt >= 0) {
    return existingAt === path.length - 1 ? path : path.slice(0, existingAt + 1);
  }
  const last = path[path.length - 1];
  if (last == null || wordRushIndexesAreAdjacent(last, index, size)) return [...path, index];
  return path;
}

function updateStats(stats: Stats, round: WordRushRound, reward: WordRushReward): Stats {
  if (stats.settled_round_ids.includes(round.round_id)) return stats;
  const longest = reward.words.reduce((best, entry) => entry.word.length > best.length ? entry.word : best, stats.longest_word);
  const record: RoundRecord = {
    round_id: round.round_id,
    grid_size: round.grid_size as WordRushGridSize,
    date: reward.settled_at,
    score: reward.length_coins,
    words: reward.word_count,
    coins: reward.coins,
    longest_word: reward.words.reduce((best, entry) => entry.word.length > best.length ? entry.word : best, ""),
  };
  const gridKey = String(round.grid_size) as "4" | "5" | "6";
  return {
    ...stats,
    best_by_grid: { ...stats.best_by_grid, [gridKey]: Math.max(stats.best_by_grid[gridKey], reward.length_coins) },
    total_rounds: stats.total_rounds + 1,
    total_words: stats.total_words + reward.word_count,
    lifetime_coins: stats.lifetime_coins + reward.coins,
    longest_word: longest,
    history: [record, ...stats.history].slice(0, 20),
    settled_round_ids: [round.round_id, ...stats.settled_round_ids].slice(0, 50),
  };
}

function wordBreakdown(words: readonly string[]): WordRushRewardBreakdown {
  return calculateWordRushReward(words);
}

export function WordRushPage({ userId, refresh, notify }: Props) {
  const [data, setData] = useState<LocalData>(() => readLocalData(userId));
  const [now, setNow] = useState(Date.now());
  const [starting, setStarting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [advancingBoard, setAdvancingBoard] = useState(false);
  const [message, setMessage] = useState("");
  const [pageError, setPageError] = useState("");
  const pointerId = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const finishingRef = useRef(false);
  const advancingBoardRef = useRef(false);
  const recoveredAdvanceRequest = useRef<string | null>(null);
  const recoveredRefreshRequest = useRef<string | null>(null);
  const active = data.active;
  const remaining = active ? secondsRemaining(active.round, now) : 0;
  const breakdown = useMemo(() => wordBreakdown(active
    ? [...new Set([...active.completed_words, ...active.entries.map((entry) => entry.word.toLowerCase())])]
    : []), [active?.completed_words, active?.entries]);
  const possibleBoardWords = useMemo(
    () => active && active.round.grid_size === 6 ? findAllWordRushWords(active.round.board, 6) : [],
    [active?.round.board, active?.round.grid_size],
  );
  const currentWord = active
    ? active.draft_path.map((index) => active.round.board[index] ?? "").join("").toLowerCase()
    : "";
  const longestBest = data.stats.best_by_grid["6"];
  const canRefreshBoard = Boolean(active
    && !active.manual_refresh_used
    && !active.pending_refresh_request_id
    && !active.pending_advance_request_id
    && !finishing
    && !advancingBoard
    && remaining > 0);
  const canConfirmWord = Boolean(active
    && active.draft_path.length >= 3
    && !finishing
    && !advancingBoard
    && remaining > 0);

  useEffect(() => {
    try { localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(data)); }
    catch { /* Local records are best-effort; wallet rewards still settle server-side. */ }
  }, [data, userId]);

  const finishRound = useCallback(async (run: ActiveRound) => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    setFinishing(true);
    setPageError("");
    try {
      const reward = await finishWordRushRound(run.round.round_id, run.finish_request_id, run.entries);
      setData((previous) => ({
        stats: updateStats(previous.stats, run.round, reward),
        active: null,
        preferred_grid_size: previous.preferred_grid_size,
        last_result: {
          ...reward,
          new_personal_best: reward.length_coins > previous.stats.best_by_grid[String(run.round.grid_size) as "4" | "5" | "6"],
        },
      }));
      const bonusMessage = reward.full_board_bonus_coins
        ? " That includes the 1,000-coin bonus for finding every possible word on a board."
        : "";
      setMessage(`Round settled: ${reward.coins.toLocaleString()} coins added to your wallet.${bonusMessage}`);
      notify(`${reward.coins.toLocaleString()} Word Rush coins added to your wallet.${bonusMessage}`, "success");
      try { await refresh(); } catch { /* Settlement already succeeded; the wallet panel can refresh later. */ }
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Could not settle the round yet.");
    } finally {
      finishingRef.current = false;
      setFinishing(false);
    }
  }, [notify, refresh]);

  const advanceBoard = useCallback(async (run: ActiveRound) => {
    const requestId = run.pending_advance_request_id;
    if (!requestId || advancingBoardRef.current || finishingRef.current) return;
    advancingBoardRef.current = true;
    setAdvancingBoard(true);
    setPageError("");
    try {
      const next = await advanceWordRushBoard(run.round.round_id, requestId, run.entries);
      setData((previous) => {
        if (!previous.active
          || previous.active.round.round_id !== run.round.round_id
          || previous.active.pending_advance_request_id !== requestId) return previous;
        const completedWords = [...new Set([
          ...previous.active.completed_words,
          ...previous.active.entries.map((entry) => entry.word.toLowerCase()),
        ])];
        return {
          ...previous,
          active: {
            ...previous.active,
            round: {
              ...previous.active.round,
              grid_size: next.grid_size,
              board: next.board,
              duration_seconds: next.duration_seconds,
              started_at: next.started_at,
            },
            entries: [],
            completed_words: completedWords,
            cleared_board_count: next.cleared_boards,
            pending_advance_request_id: null,
            draft_path: [],
          },
        };
      });
      setMessage("You found every possible word! A fresh board is ready. Your one-time 1,000-coin bonus will be added when the round ends.");
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Could not load the next board. Retry to continue your round.");
    } finally {
      advancingBoardRef.current = false;
      setAdvancingBoard(false);
    }
  }, []);

  const refreshBoard = useCallback(async (run: ActiveRound) => {
    const requestId = run.pending_refresh_request_id;
    if (!requestId || advancingBoardRef.current || finishingRef.current) return;
    advancingBoardRef.current = true;
    setAdvancingBoard(true);
    setPageError("");
    try {
      const next = await refreshWordRushBoard(run.round.round_id, requestId, run.entries);
      setData((previous) => {
        if (!previous.active
          || previous.active.round.round_id !== run.round.round_id
          || previous.active.pending_refresh_request_id !== requestId) return previous;
        const completedWords = [...new Set([
          ...previous.active.completed_words,
          ...previous.active.entries.map((entry) => entry.word.toLowerCase()),
        ])];
        return {
          ...previous,
          active: {
            ...previous.active,
            round: {
              ...previous.active.round,
              grid_size: next.grid_size,
              board: next.board,
              duration_seconds: next.duration_seconds,
              started_at: next.started_at,
            },
            entries: [],
            completed_words: completedWords,
            cleared_board_count: next.cleared_boards,
            manual_refresh_used: true,
            pending_refresh_request_id: null,
            draft_path: [],
          },
        };
      });
      setMessage("Fresh board ready. Your found words are saved, and the round timer keeps running.");
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Could not refresh the board yet. Retry to continue your round.");
    } finally {
      advancingBoardRef.current = false;
      setAdvancingBoard(false);
    }
  }, []);

  const requestManualRefresh = () => {
    if (!active || active.manual_refresh_used || active.pending_refresh_request_id
      || active.pending_advance_request_id || finishing || advancingBoard || finishingRef.current
      || advancingBoardRef.current || remaining === 0) return;
    const run = { ...active, pending_refresh_request_id: crypto.randomUUID() };
    const nextData = { ...data, active: run };
    try { localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(nextData)); }
    catch { /* The saved request ID and server-side one-use guard still protect retries. */ }
    setData(nextData);
    setMessage("Saving your found words and preparing a fresh board.");
    void refreshBoard(run);
  };

  useEffect(() => {
    if (!active) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [active?.round.round_id]);

  useEffect(() => {
    if (active && remaining === 0 && !finishing && !advancingBoard) void finishRound(active);
  }, [active, remaining, finishing, advancingBoard, finishRound]);

  useEffect(() => {
    if (!active?.pending_advance_request_id) return;
    const requestKey = `${active.round.round_id}:${active.pending_advance_request_id}`;
    if (recoveredAdvanceRequest.current === requestKey) return;
    recoveredAdvanceRequest.current = requestKey;
    void advanceBoard(active);
  }, [active?.round.round_id, active?.pending_advance_request_id, advanceBoard]);

  useEffect(() => {
    if (!active?.pending_refresh_request_id) return;
    const requestKey = `${active.round.round_id}:${active.pending_refresh_request_id}`;
    if (recoveredRefreshRequest.current === requestKey) return;
    recoveredRefreshRequest.current = requestKey;
    void refreshBoard(active);
  }, [active?.round.round_id, active?.pending_refresh_request_id, refreshBoard]);

  const startRound = async () => {
    const size = WORD_RUSH_GRID_SIZE;
    setStarting(true);
    setPageError("");
    setMessage("");
    setData((previous) => ({ ...previous, preferred_grid_size: size }));
    try {
      const round = await startWordRushRound(size);
      const run: ActiveRound = {
        round,
        entries: [],
        completed_words: [],
        cleared_board_count: 0,
        pending_advance_request_id: null,
        manual_refresh_used: false,
        pending_refresh_request_id: null,
        draft_path: [],
        finish_request_id: crypto.randomUUID(),
      };
      setData((previous) => ({ ...previous, active: run, last_result: null }));
      setNow(Date.now());
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Could not start a new round.");
    } finally {
      setStarting(false);
    }
  };

  const selectTile = (index: number) => {
    if (!active || remaining === 0 || finishing || advancingBoard || finishingRef.current || advancingBoardRef.current) return;
    setData((previous) => {
      if (!previous.active) return previous;
      return { ...previous, active: { ...previous.active, draft_path: addTileToPath(previous.active.draft_path, index, previous.active.round.grid_size as WordRushGridSize) } };
    });
    setMessage("");
  };

  const submitWord = () => {
    if (!active || remaining === 0 || finishing || advancingBoard || finishingRef.current || advancingBoardRef.current) return;
    if (active.draft_path.length < 3) { setMessage("Words need at least three letters."); return; }
    if (!isWordRushDictionaryWord(currentWord)) { setMessage("That word is not in the game dictionary."); return; }
    if (active.entries.some((entry) => entry.word.toLowerCase() === currentWord)) { setMessage("You already found that word on this board."); return; }
    const entry: WordRushEntry = { word: currentWord, path: [...active.draft_path] };
    const nextEntries = [...active.entries, entry];
    const foundWords = new Set(nextEntries.map((word) => word.word.toLowerCase()));
    const boardCleared = possibleBoardWords.length > 0 && possibleBoardWords.every((word) => foundWords.has(word));
    const alreadyCounted = active.completed_words.includes(currentWord);
    const pendingRun = boardCleared
      ? { ...active, entries: nextEntries, draft_path: [], pending_advance_request_id: crypto.randomUUID() }
      : null;
    if (pendingRun) {
      try {
        localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify({ ...data, active: pendingRun }));
      } catch { /* The server still records the transition; local persistence is best-effort. */ }
    }
    setData((previous) => previous.active
      ? {
        ...previous,
        active: {
          ...previous.active,
          entries: nextEntries,
          draft_path: [],
          ...(pendingRun ? { pending_advance_request_id: pendingRun.pending_advance_request_id } : {}),
        },
      }
      : previous);
    if (boardCleared && pendingRun) {
      setMessage("All possible words found! Loading a fresh board. Clear at least one board to earn a one-time 1,000-coin round bonus.");
      void advanceBoard(pendingRun);
    } else if (alreadyCounted) {
      setMessage("Already counted in this round; it still counts toward clearing this board.");
    } else {
      setMessage(`Found “${currentWord.toUpperCase()}” · ${wordRushLengthCoins(currentWord.length) + 2} coins pending.`);
    }
  };

  const clearPath = () => {
    setData((previous) => previous.active ? { ...previous, active: { ...previous.active, draft_path: [] } } : previous);
    setMessage("");
  };

  const beginPointer = (event: ReactPointerEvent<HTMLButtonElement>, index: number) => {
    if (!active || event.button !== 0) return;
    event.preventDefault();
    pointerId.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    suppressClick.current = true;
    selectTile(index);
  };

  const movePointer = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (pointerId.current !== event.pointerId || !active) return;
    const element = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-word-rush-index]");
    const index = Number(element?.dataset.wordRushIndex);
    if (Number.isInteger(index)) selectTile(index);
  };

  const endPointer = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (pointerId.current !== event.pointerId) return;
    pointerId.current = null;
    window.setTimeout(() => { suppressClick.current = false; }, 0);
  };

  const clickTile = (index: number) => {
    if (suppressClick.current) return;
    selectTile(index);
  };

  return <main className="page-wrap word-rush-page">
    <Link href="/minigames" className="btn secondary wr-back"><ArrowLeft size={16} />All minigames</Link>
    <header className="wr-hero panel">
      <div className="wr-hero-icon"><Dices size={24} aria-hidden="true" /></div>
      <div>
        <div className="eyebrow">Solo word game</div>
        <h1>Word Rush</h1>
        <p>Find as many connected words as you can before time runs out.</p>
      </div>
      <div className="wr-best"><Trophy size={17} /><span><strong>{longestBest.toLocaleString()}</strong><small>best score</small></span></div>
    </header>

    {!active && pageError && <div className="notice error wr-notice" role="alert">{pageError}</div>}
    {!active && message && <div className="notice wr-notice" role="status">{message}</div>}

    {active ? <GameFullscreen
      game="word-rush"
      title="Word Rush"
      scope="wr"
      autoExpandOnMobile
      expandedExtra={() => <div className="wr-fullscreen-controls" aria-label="Word Rush controls" data-testid="word-rush-fullscreen-controls">
        <div className="wr-fullscreen-summary" aria-label="Round score and remaining time" aria-live="polite" data-testid="word-rush-fullscreen-summary">
          <span className="wr-fullscreen-score"><Trophy size={15} aria-hidden="true" /><span><small>Score</small><strong>{breakdown.lengthCoins.toLocaleString()}</strong></span></span>
          <span className={`wr-fullscreen-time ${remaining <= 15 ? "urgent" : ""}`}><Clock3 size={15} aria-hidden="true" /><span><small>Time</small><strong>{finishing ? "Saving…" : formatTime(remaining)}</strong></span></span>
        </div>
        <div className="wr-current-word" aria-live="polite" data-testid="word-rush-current-word-fullscreen">
          {currentWord ? currentWord.toUpperCase() : "Select letters"}
        </div>
        <button type="button" className="btn secondary"
          disabled={!canRefreshBoard}
          onClick={requestManualRefresh}
          data-testid="button-word-rush-refresh-fullscreen"
          aria-label={active.pending_refresh_request_id ? "Refreshing the board" : active.manual_refresh_used ? "Board refresh used" : "Refresh board"}>
          {active.pending_refresh_request_id ? <><LoaderCircle size={15} className="wr-spin" />Refreshing…</>
            : active.manual_refresh_used ? <><Check size={15} />Refresh used</>
              : <><RotateCcw size={15} /><span className="wr-refresh-fullscreen-label">Refresh board</span><span className="wr-refresh-fullscreen-short">Refresh</span></>}
        </button>
        <button type="button" className="btn secondary"
          disabled={!active.draft_path.length || finishing || advancingBoard || remaining === 0}
          onClick={clearPath}
          data-testid="button-word-rush-clear-fullscreen">
          <Delete size={16} />Clear
        </button>
        <button type="button" className="btn"
          disabled={!canConfirmWord}
          onClick={submitWord}
          data-testid="button-word-rush-confirm-fullscreen">
          <Check size={16} />Confirm
        </button>
      </div>}
    >
      <>
      {pageError && <div className="notice error wr-notice" role="alert">{pageError}
        {remaining === 0 && <button type="button" className="btn secondary" disabled={finishing} onClick={() => void finishRound(active)}><RotateCcw size={15} />Retry reward settlement</button>}
        {active.pending_advance_request_id && remaining > 0 && <button type="button" className="btn secondary" disabled={advancingBoard} onClick={() => void advanceBoard(active)}><RotateCcw size={15} />Retry new board</button>}
        {active.pending_refresh_request_id && remaining > 0 && <button type="button" className="btn secondary" disabled={advancingBoard} onClick={() => void refreshBoard(active)}><RotateCcw size={15} />Retry board refresh</button>}
      </div>}
      {message && <div className="notice wr-notice" role="status">{message}</div>}
      <section className="wr-round-head panel">
        <div><div className="eyebrow">{active.round.grid_size} × {active.round.grid_size} grid</div><h2>Round in progress</h2></div>
        <div className={`wr-timer ${remaining <= 15 ? "urgent" : ""}`} aria-live="polite"><Clock3 size={19} /><span>{finishing ? "Saving…" : formatTime(remaining)}</span></div>
      </section>
      {advancingBoard && <div className="notice wr-clear-notice" role="status">
        {active.pending_refresh_request_id
          ? "Refreshing your board. Your found words are saved and the round timer continues."
          : "You found every possible word. Preparing your fresh board; the round timer continues."}
      </div>}
      {active.cleared_board_count > 0 && <div className="notice wr-clear-notice" role="status" data-testid="word-rush-full-board-bonus">
        You cleared {active.cleared_board_count} board{active.cleared_board_count === 1 ? "" : "s"}. Your one-time +1,000-coin bonus will be added when this round ends.
      </div>}
      <section className="wr-play-layout">
        <div className="wr-board-card panel">
          <p className="wr-instructions">Drag across neighboring letters, or tap them in order. Each tile can only be used once in a word.</p>
          <div className={`wr-grid grid-${active.round.grid_size}`} role="group" aria-label={`${active.round.grid_size} by ${active.round.grid_size} letter grid`} data-testid="word-rush-grid">
            {active.round.board.map((letter, index) => {
              const pathPosition = active.draft_path.indexOf(index);
              return <button
                key={`${index}-${letter}`}
                type="button"
                className={`wr-tile ${pathPosition >= 0 ? "selected" : ""}`}
                disabled={advancingBoard || remaining === 0 || finishing}
                aria-label={`Letter ${letter}${pathPosition >= 0 ? `, selection ${pathPosition + 1}` : ""}`}
                aria-pressed={pathPosition >= 0}
                data-word-rush-index={index}
                data-testid={`word-rush-tile-${index}`}
                onPointerDown={(event) => beginPointer(event, index)}
                onPointerMove={movePointer}
                onPointerUp={endPointer}
                onPointerCancel={endPointer}
                onClick={() => clickTile(index)}
              >{letter}</button>;
            })}
          </div>
          <div className="wr-refresh-row">
            <div><strong>One optional refresh</strong><span>Save found words and try a new board. The timer keeps running.</span></div>
            <button
              type="button"
              className="btn secondary"
              disabled={!canRefreshBoard}
              onClick={requestManualRefresh}
              data-testid="button-word-rush-refresh"
            >
              {active.pending_refresh_request_id ? <><LoaderCircle size={15} className="wr-spin" />Refreshing…</>
                : active.manual_refresh_used ? <><Check size={15} />Refresh used</>
                  : <><RotateCcw size={15} />Refresh board</>}
            </button>
          </div>
          <div className="wr-word-entry">
            <div className="wr-current-word" aria-live="polite" data-testid="word-rush-current-word">{currentWord ? currentWord.toUpperCase() : "Select letters"}</div>
            <div className="wr-actions">
              <button type="button" className="btn secondary" disabled={!active.draft_path.length || finishing || advancingBoard || remaining === 0} onClick={clearPath}><Delete size={16} />Clear</button>
              <button type="button" className="btn" disabled={!canConfirmWord} onClick={submitWord}><Check size={16} />Submit word</button>
            </div>
          </div>
        </div>

        <aside className="wr-sidebar">
          <section className="panel wr-score-card">
            <div className="eyebrow">Round tally</div>
            <div className="wr-score-value">{breakdown.lengthCoins.toLocaleString()} <small>score</small></div>
            <div className="wr-stat-line"><span>Valid words</span><strong>{breakdown.wordCount}</strong></div>
            <div className="wr-stat-line"><span>Length-based coins</span><strong>{breakdown.lengthCoins}</strong></div>
            <div className="wr-stat-line"><span>+2 per word</span><strong>{breakdown.wordBonusCoins}</strong></div>
            <div className="wr-stat-line"><span>Five-word bonuses</span><strong>+{breakdown.fiveWordBonusCoins}</strong></div>
            {(active.cleared_board_count > 0 || active.pending_advance_request_id) && <div className="wr-stat-line"><span>Full-board bonus</span><strong>+1,000</strong></div>}
            <div className="wr-pending-coins"><Coins size={17} />{(breakdown.totalCoins + (active.cleared_board_count > 0 || active.pending_advance_request_id ? 1000 : 0)).toLocaleString()} coins pending</div>
            <p className="wr-small-note">Coins are added to your wallet after the timer ends and your words are verified.</p>
          </section>
          <section className="panel wr-found-card">
            <div className="wr-found-heading"><div><div className="eyebrow">Found this board</div><h3>{active.entries.length} words</h3></div><Sparkles size={17} /></div>
            {active.entries.length ? <ul className="wr-found-list">
              {[...active.entries].reverse().map((entry) => {
                const alreadyCounted = active.completed_words.includes(entry.word.toLowerCase());
                return <li key={`${entry.word}-${entry.path.join(".")}`}><strong>{entry.word.toUpperCase()}</strong><span>{alreadyCounted ? "Already counted" : `+${wordRushLengthCoins(entry.word.length) + 2}`}</span></li>;
              })}
            </ul> : <p className="wr-empty">Valid words appear here. Repeated words only count once.</p>}
          </section>
        </aside>
      </section>
      </>
    </GameFullscreen> : <>
      <section className="wr-size-section">
        <div className="wr-section-title"><div><div className="eyebrow">The challenge</div><h2>6×6 letter grid</h2></div><BookOpen size={20} /></div>
        <div className="wr-size-grid">
          <button className="panel wr-size-card" type="button" disabled={starting}
            onClick={() => void startRound()} data-testid="button-word-rush-size-6">
            <span className="wr-size-letters">6×6</span>
            <strong>Word Rush</strong>
            <span>{WORD_RUSH_DURATIONS[WORD_RUSH_GRID_SIZE]} seconds</span>
            {starting ? <LoaderCircle size={18} className="wr-spin" /> : <span className="wr-start-label">Start round <ArrowLeft size={15} /></span>}
          </button>
        </div>
      </section>
      <section className="wr-how panel">
        <div className="eyebrow">How scoring works</div>
        <h2>Build words from connected letters</h2>
        <p>Words need at least three letters. Adjacent tiles include horizontal, vertical, and diagonal neighbors. Each tile can be used once per word, and each word only counts once per round.</p>
        <div className="wr-reward-grid">
          <div><strong>Length score</strong><span>3 letters = 1 point; longer words score more.</span></div>
          <div><strong>Coins</strong><span>Get double the length-based coins, +2 coins per word, and +10 for every five words.</span></div>
          <div><strong>Full-board bonus</strong><span>Find every possible word on a 6×6 board to unlock one +1,000-coin bonus for that round.</span></div>
        </div>
        <p className="wr-small-note">Rewards are checked by the game service and added to your Beast Fusion wallet when a round ends. Personal records stay on this device.</p>
      </section>
    </>}

    {data.last_result && !active && <section className="panel wr-last-result" data-testid="word-rush-last-result">
      <div className="eyebrow">{data.last_result.new_personal_best ? "New personal best" : "Last round"}</div><h2>{data.last_result.word_count} words · {data.last_result.coins.toLocaleString()} coins</h2>
      <p>{data.last_result.length_coins} length coins + {data.last_result.word_bonus_coins} word coins + {data.last_result.five_word_bonus_coins} five-word bonus{data.last_result.full_board_bonus_coins ? ` + ${data.last_result.full_board_bonus_coins} full-board bonus for finding every possible word on a 6×6 board` : ""}. Wallet balance: {data.last_result.balance.toLocaleString()}.</p>
      {data.last_result.words.length > 0 && <p>Longest word: <strong>{data.last_result.words.reduce((best, entry) => entry.word.length > best.length ? entry.word : best, "").toUpperCase()}</strong>.</p>}
      {data.last_result.words.length > 0 && <div className="wr-result-words">{data.last_result.words.map((entry) => <span key={entry.word}>{entry.word.toUpperCase()} <small>+{entry.coins}</small></span>)}</div>}
    </section>}
    {data.last_result && !active && <MinigameTreasureBonus game="word_rush" id={data.last_result.round_id} />}

    <section className="panel wr-records" aria-label="Word Rush personal records">
      <div className="wr-section-title"><div><div className="eyebrow">Your records</div><h2>Personal bests</h2></div><Trophy size={20} /></div>
      <div className="wr-record-grid">
        <div className="wr-record"><span>6×6</span><strong>{data.stats.best_by_grid["6"].toLocaleString()}</strong><small>best score</small></div>
        <div className="wr-record"><span>All rounds</span><strong>{data.stats.total_rounds.toLocaleString()}</strong><small>played</small></div>
        <div className="wr-record"><span>Words</span><strong>{data.stats.total_words.toLocaleString()}</strong><small>found</small></div>
        <div className="wr-record"><span>Coins</span><strong>{data.stats.lifetime_coins.toLocaleString()}</strong><small>earned here</small></div>
        <div className="wr-record"><span>Longest word</span><strong>{data.stats.longest_word ? data.stats.longest_word.toUpperCase() : "—"}</strong><small>{data.stats.longest_word ? `${data.stats.longest_word.length} letters` : "not set"}</small></div>
        <div className="wr-record"><span>Average coins</span><strong>{data.stats.total_rounds ? Math.round(data.stats.lifetime_coins / data.stats.total_rounds).toLocaleString() : "0"}</strong><small>per round</small></div>
      </div>
    </section>

    {data.stats.history.length > 0 && <section className="panel wr-history">
      <div className="eyebrow">Recent rounds</div><h2>Last {data.stats.history.length} results</h2>
      <div className="wr-history-list">{data.stats.history.map((record) => <div className="wr-history-row" key={record.round_id}>
        <span><strong>{record.grid_size}×{record.grid_size}</strong><small>{new Date(record.date).toLocaleDateString()}</small></span>
        <span>{record.words} words · {record.score} score</span><strong>+{record.coins} coins</strong>
      </div>)}</div>
    </section>}
  </main>;
}
