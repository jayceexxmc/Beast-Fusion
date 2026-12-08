import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import './offline-beastdoku.css';
import type { GameRewardReceipt, OfflineSaveSlot } from './lib/data-providers/contracts';
import type { SQLiteDataProvider } from './lib/data-providers/sqlite-data-provider';
import { OfflineGameWeeklyLeaderboard } from './OfflineGameWeeklyLeaderboard';
import {
  countOfflineBeastdokuSolutions,
  generateOfflineBeastdoku,
  offlineBeastdokuIsSolved,
  validOfflineBeastdokuBoard,
  type OfflineBeastdokuDifficulty,
} from './lib/offline-beastdoku-engine';

type Difficulty = OfflineBeastdokuDifficulty;
type SavedPuzzle = {
  id: string;
  difficulty: Difficulty;
  number: number;
  givens: number[];
  solution: number[];
  board: number[];
  completedCount: number;
  checksRemaining: number;
  checkedCorrectCells: number[];
  checkedIncorrectCells: number[];
  completedAt: string | null;
  rewardSettled: boolean;
  reward?: GameRewardReceipt;
  notes?: Record<string, number[]>;
};

const DIFFICULTIES: Array<{
  id: Difficulty;
  label: string;
  rewardXp: number;
  rewardCoins: number;
  checks: number;
}> = [
  { id: 'easiest', label: 'Easiest', rewardXp: 100, rewardCoins: 50, checks: 10 },
  { id: 'easy', label: 'Normal', rewardXp: 800, rewardCoins: 400, checks: 10 },
  { id: 'normal', label: 'Hard', rewardXp: 1_600, rewardCoins: 800, checks: 5 },
];

const STATE_VERSION = 1;
const stateKey = (difficulty: Difficulty) => `offline-beastdoku:${difficulty}`;
const blankPuzzles = (): Record<Difficulty, SavedPuzzle | null> => ({
  easiest: null,
  easy: null,
  normal: null,
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validReceipt(value: unknown): value is GameRewardReceipt {
  if (!isRecord(value)) return false;
  return ['balance', 'totalXp', 'level', 'coins', 'accountXp'].every((key) =>
    Number.isSafeInteger(value[key]) && Number(value[key]) >= 0)
    && typeof value.duplicate === 'boolean';
}

function isSavedPuzzle(value: unknown, difficulty: Difficulty): value is SavedPuzzle {
  if (!isRecord(value) || !Array.isArray(value.givens) || !Array.isArray(value.solution)
    || !Array.isArray(value.board) || !Array.isArray(value.checkedCorrectCells)
    || !Array.isArray(value.checkedIncorrectCells)) return false;
  const givens = value.givens as number[];
  const solution = value.solution as number[];
  const board = value.board as number[];
  const checkedCorrectCells = value.checkedCorrectCells as number[];
  const checkedIncorrectCells = value.checkedIncorrectCells as number[];
  const size = difficulty === 'easiest' ? 6 : 9;
  const totalCells = size * size;
  const numericBoard = (board: unknown[]) => board.length === totalCells
    && board.every((cell) => Number.isInteger(cell) && Number(cell) >= 0 && Number(cell) <= size);
  const notes = value.notes;
  const notesValid = notes == null || (isRecord(notes)
    && Object.entries(notes).every(([index, cellNotes]) =>
      /^\d+$/.test(index) && Number(index) < totalCells && Array.isArray(cellNotes)
      && cellNotes.every((note) => Number.isInteger(note) && Number(note) >= 1 && Number(note) <= size)));
  return value.difficulty === difficulty
    && typeof value.id === 'string' && value.id.length > 0
    && Number.isSafeInteger(value.number) && Number(value.number) > 0
    && Number.isSafeInteger(value.completedCount) && Number(value.completedCount) >= 0
    && numericBoard(givens) && numericBoard(solution) && numericBoard(board)
    && givens.every((cell, index) => Number(cell) === 0 || Number(cell) === Number(solution[index]))
    && givens.every((cell, index) => Number(cell) === 0 || Number(board[index]) === Number(cell))
    && validOfflineBeastdokuBoard(givens, size)
    && validOfflineBeastdokuBoard(solution, size)
    && Number.isSafeInteger(value.checksRemaining) && Number(value.checksRemaining) >= 0
    && Number(value.checksRemaining) <= DIFFICULTIES.find((item) => item.id === difficulty)!.checks
    && checkedCorrectCells.every((index) => Number.isInteger(index) && Number(index) >= 0 && Number(index) < totalCells)
    && checkedIncorrectCells.every((index) => Number.isInteger(index) && Number(index) >= 0 && Number(index) < totalCells)
    && new Set(checkedCorrectCells).size === checkedCorrectCells.length
    && new Set(checkedIncorrectCells).size === checkedIncorrectCells.length
    && checkedCorrectCells.every((index) => !checkedIncorrectCells.includes(index))
    && (value.completedAt == null || (typeof value.completedAt === 'string' && Number.isFinite(Date.parse(value.completedAt))))
    && typeof value.rewardSettled === 'boolean'
    && (value.reward == null || validReceipt(value.reward))
    && (!value.rewardSettled || !!value.reward)
    && notesValid;
}

function newPuzzleId(): string {
  if (typeof crypto === 'undefined' || typeof crypto.randomUUID !== 'function') {
    throw new Error('Secure random numbers are unavailable on this device.');
  }
  return crypto.randomUUID();
}

function createPuzzle(difficulty: Difficulty, number: number, completedCount: number): SavedPuzzle {
  const generated = generateOfflineBeastdoku(difficulty);
  const size = difficulty === 'easiest' ? 6 : 9;
  if (generated.givens.length !== size * size || generated.solution.length !== size * size
    || !validOfflineBeastdokuBoard(generated.givens, size)
    || !validOfflineBeastdokuBoard(generated.solution, size)
    || countOfflineBeastdokuSolutions(generated.givens) !== 1
    || !offlineBeastdokuIsSolved(generated.solution, generated.solution)) {
    throw new Error('A valid local Beastdoku puzzle could not be prepared. Try again.');
  }
  const definition = DIFFICULTIES.find((item) => item.id === difficulty)!;
  return {
    id: newPuzzleId(),
    difficulty,
    number,
    givens: [...generated.givens],
    solution: [...generated.solution],
    board: [...generated.givens],
    completedCount,
    checksRemaining: definition.checks,
    checkedCorrectCells: [],
    checkedIncorrectCells: [],
    completedAt: null,
    rewardSettled: false,
  };
}

function sharesUnit(a: number, b: number, size: number): boolean {
  const boxRows = size === 6 ? 2 : 3;
  const boxColumns = size / boxRows;
  const rowA = Math.floor(a / size);
  const columnA = a % size;
  const rowB = Math.floor(b / size);
  const columnB = b % size;
  return rowA === rowB
    || columnA === columnB
    || (Math.floor(rowA / boxRows) === Math.floor(rowB / boxRows)
      && Math.floor(columnA / boxColumns) === Math.floor(columnB / boxColumns));
}

function hasCellConflict(board: number[], index: number, size: number): boolean {
  const value = board[index];
  if (!value) return false;
  return board.some((other, otherIndex) => otherIndex !== index
    && other === value && sharesUnit(index, otherIndex, size));
}

function isCompleted(puzzle: SavedPuzzle): boolean {
  return !!puzzle.completedAt || offlineBeastdokuIsSolved(puzzle.board, puzzle.solution);
}

export function OfflineBeastdokuPanel({
  provider,
  slot,
  progressRevision,
  onProgress,
}: {
  provider: SQLiteDataProvider;
  slot: OfflineSaveSlot;
  progressRevision: number;
  onProgress: () => void;
}) {
  const [puzzles, setPuzzles] = useState<Record<Difficulty, SavedPuzzle | null>>(blankPuzzles);
  const [difficulty, setDifficulty] = useState<Difficulty>('easiest');
  const [selectedCell, setSelectedCell] = useState(0);
  const [notesMode, setNotesMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [replacePrompt, setReplacePrompt] = useState(false);
  const [showStart, setShowStart] = useState(false);
  const puzzlesRef = useRef(puzzles);
  const busyRef = useRef(false);
  const pendingSaveRef = useRef<{ difficulty: Difficulty; puzzle: SavedPuzzle } | null>(null);
  const rewardInFlightRef = useRef('');

  const setPuzzleMap = useCallback((next: Record<Difficulty, SavedPuzzle | null>) => {
    puzzlesRef.current = next;
    setPuzzles(next);
  }, []);

  const loadPuzzles = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    setError('');
    try {
      const loaded = await Promise.all(DIFFICULTIES.map(async ({ id }) => {
        const saved = await provider.loadGameState<unknown>(slot.id, stateKey(id));
        if (saved === null) return [id, null] as const;
        if (!isSavedPuzzle(saved, id)) {
          throw new Error(`The saved ${DIFFICULTIES.find((item) => item.id === id)!.label} puzzle is damaged. Restore a save backup before continuing.`);
        }
        return [id, saved] as const;
      }));
      const next = blankPuzzles();
      for (const [id, puzzle] of loaded) next[id] = puzzle;
      setPuzzleMap(next);
      setLoadFailed(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your local Beastdoku saves could not be loaded.');
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [provider, setPuzzleMap, slot.id]);

  useEffect(() => { void loadPuzzles(); }, [loadPuzzles, progressRevision]);

  const savePuzzle = useCallback(async (targetDifficulty: Difficulty, nextPuzzle: SavedPuzzle) => {
    pendingSaveRef.current = { difficulty: targetDifficulty, puzzle: nextPuzzle };
    await provider.saveGameState(slot.id, stateKey(targetDifficulty), STATE_VERSION, nextPuzzle, 'automatic');
    pendingSaveRef.current = null;
    const next = { ...puzzlesRef.current, [targetDifficulty]: nextPuzzle };
    setPuzzleMap(next);
    setError('');
  }, [provider, setPuzzleMap, slot.id]);

  const runExclusive = useCallback(async (action: () => Promise<void>, allowPendingSave = false) => {
    if (busyRef.current || loading || loadFailed || (pendingSaveRef.current && !allowPendingSave)) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The local puzzle could not be saved. Retry safely.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [loadFailed, loading]);

  const startPuzzle = async (targetDifficulty: Difficulty) => {
    await runExclusive(async () => {
      const previous = puzzlesRef.current[targetDifficulty];
      const next = createPuzzle(targetDifficulty, (previous?.number ?? 0) + 1, previous?.completedCount ?? 0);
      setSelectedCell(0);
      setNotesMode(false);
      setReplacePrompt(false);
      setShowStart(false);
      await savePuzzle(targetDifficulty, next);
    });
  };

  const settleReward = useCallback(async (puzzle: SavedPuzzle) => {
    const reward = DIFFICULTIES.find((item) => item.id === puzzle.difficulty)!;
    if (!isCompleted(puzzle) || puzzle.rewardSettled || rewardInFlightRef.current === puzzle.id) return;
    rewardInFlightRef.current = puzzle.id;
    try {
      const receipt = await provider.settleGameReward({
        slotId: slot.id,
        game: 'beastdoku',
        requestId: `offline-beastdoku:${puzzle.id}:reward`,
        outcome: 'win',
        coins: reward.rewardCoins,
        accountXp: reward.rewardXp,
        levelUpCoinsPerLevel: 100,
        countsAsMatch: false,
        weeklyBoard: { game: 'beastdoku', difficulty: puzzle.difficulty },
      });
      await savePuzzle(puzzle.difficulty, {
        ...puzzle,
        completedAt: puzzle.completedAt ?? new Date().toISOString(),
        rewardSettled: true,
        completedCount: puzzle.completedCount + 1,
        reward: receipt,
      });
      onProgress();
    } finally {
      rewardInFlightRef.current = '';
    }
  }, [onProgress, provider, savePuzzle, slot.id]);

  const editCell = (value: number) => {
    const current = puzzlesRef.current[difficulty];
    if (!current || current.givens[selectedCell] !== 0 || isCompleted(current) || busyRef.current || pendingSaveRef.current) return;
    void runExclusive(async () => {
      const next = { ...current, board: [...current.board], notes: { ...(current.notes ?? {}) } };
      const cellNotes = new Set(next.notes[String(selectedCell)] ?? []);
      if (notesMode && value !== 0) {
        if (cellNotes.has(value)) cellNotes.delete(value);
        else cellNotes.add(value);
        if (cellNotes.size) next.notes[String(selectedCell)] = [...cellNotes].sort((a, b) => a - b);
        else delete next.notes[String(selectedCell)];
      } else {
        next.board[selectedCell] = value;
        delete next.notes[String(selectedCell)];
        next.checkedCorrectCells = next.checkedCorrectCells.filter((index) => index !== selectedCell);
        next.checkedIncorrectCells = next.checkedIncorrectCells.filter((index) => index !== selectedCell);
      }
      if (offlineBeastdokuIsSolved(next.board, next.solution)) next.completedAt = new Date().toISOString();
      await savePuzzle(difficulty, next);
      if (isCompleted(next)) await settleReward(next);
    });
  };

  const checkEntries = () => {
    const current = puzzlesRef.current[difficulty];
    if (!current || current.checksRemaining <= 0 || isCompleted(current)) return;
    void runExclusive(async () => {
      const correct = new Set(current.checkedCorrectCells);
      const incorrect = new Set(current.checkedIncorrectCells);
      current.board.forEach((value, index) => {
        if (value === 0 || current.givens[index] !== 0) return;
        if (value === current.solution[index]) {
          correct.add(index);
          incorrect.delete(index);
        } else {
          incorrect.add(index);
          correct.delete(index);
        }
      });
      await savePuzzle(difficulty, {
        ...current,
        checksRemaining: current.checksRemaining - 1,
        checkedCorrectCells: [...correct],
        checkedIncorrectCells: [...incorrect],
      });
    });
  };

  const retryPendingSave = () => {
    const pending = pendingSaveRef.current;
    if (!pending || busyRef.current) return;
    void runExclusive(async () => {
      await savePuzzle(pending.difficulty, pending.puzzle);
      if (isCompleted(pending.puzzle)) await settleReward(pending.puzzle);
    }, true);
  };

  const retryReward = () => {
    const current = puzzlesRef.current[difficulty];
    if (!current || current.rewardSettled) return;
    void runExclusive(() => settleReward(current));
  };

  const clearCell = () => editCell(0);
  const current = puzzles[difficulty];
  const definition = DIFFICULTIES.find((item) => item.id === difficulty)!;
  const size = difficulty === 'easiest' ? 6 : 9;
  const totalCells = size * size;
  const hasPendingSave = !!pendingSaveRef.current;
  const canEdit = !!current && !isCompleted(current) && !busy && !hasPendingSave;
  const cellSelectedValue = current?.board[selectedCell] ?? 0;

  const handleBoardKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!current) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const delta = event.key === 'ArrowUp' ? -size : event.key === 'ArrowDown' ? size : event.key === 'ArrowLeft' ? -1 : 1;
      const next = Math.max(0, Math.min(totalCells - 1, selectedCell + delta));
      setSelectedCell(next);
      event.currentTarget.querySelector<HTMLButtonElement>(`[data-offline-beastdoku-cell="${next}"]`)?.focus();
      return;
    }
    if (/^[1-9]$/.test(event.key)) {
      event.preventDefault();
      if (Number(event.key) <= size) editCell(Number(event.key));
    } else if (event.key === 'Backspace' || event.key === 'Delete' || event.key === '0') {
      event.preventDefault();
      clearCell();
    }
  };

  return (
    <section className="offline-card offline-beastdoku" aria-labelledby="offline-beastdoku-title">
      <div className="offline-beastdoku-heading">
        <div>
          <p className="offline-eyebrow">Solo puzzle · local save · no internet</p>
          <h2 id="offline-beastdoku-title">Beastdoku</h2>
        </div>
        <span className="offline-beastdoku-mark" aria-hidden="true">{size} × {size}</span>
      </div>
      <p className="offline-beastdoku-intro">
        Fill each row, column, and box with one of every number. Easiest uses a 6 × 6 board with 2 × 3 boxes; Normal and Hard use 9 × 9 boards. Each mode keeps its own save.
      </p>

      <div className="offline-beastdoku-difficulties" role="group" aria-label="Puzzle difficulty">
        {DIFFICULTIES.map((item) => (
          <button
            className={`offline-beastdoku-difficulty${difficulty === item.id ? ' is-active' : ''}`}
            type="button"
            key={item.id}
            aria-pressed={difficulty === item.id}
            disabled={busy || loading || loadFailed}
            onClick={() => {
              setDifficulty(item.id);
              setSelectedCell(0);
              setReplacePrompt(false);
              setShowStart(false);
            }}
          >
            <strong>{item.label}</strong>
            <span>{item.rewardXp.toLocaleString()} XP · {item.rewardCoins.toLocaleString()} Coins</span>
          </button>
        ))}
      </div>
      <div className="offline-beastdoku-cleared" aria-label="Lifetime puzzles solved">
        {DIFFICULTIES.map((item) => (
          <div key={item.id}>
            <span>{item.label} cleared</span>
            <strong>{(puzzles[item.id]?.completedCount ?? 0).toLocaleString()}</strong>
          </div>
        ))}
      </div>

      {loading ? (
        <div className="offline-beastdoku-main" aria-label="Loading saved puzzles">
          <div className="offline-beastdoku-skeleton" role="status">
            {Array.from({ length: 9 }, (_, index) => <span key={index} />)}
          </div>
          <p className="offline-beastdoku-hint">Opening your local puzzle saves…</p>
        </div>
      ) : loadFailed ? (
        <div className="offline-beastdoku-error-state" role="alert">
          <strong>Saved puzzle data needs attention</strong>
          <p>{error || 'The local puzzle could not be read. Your saved progress has not been replaced.'}</p>
          <button className="offline-beastdoku-action is-primary offline-beastdoku-retry" type="button" onClick={() => void loadPuzzles()}>
            Retry loading
          </button>
        </div>
      ) : !current || showStart ? (
        <div className="offline-beastdoku-empty">
          <strong>{current ? `${definition.label} puzzle ${current.number} is safely saved` : `No ${definition.label} puzzle yet`}</strong>
          <p>
            {current
              ? 'Start another local puzzle when you are ready. This difficulty’s current save will be replaced.'
              : 'Generate a fresh puzzle from the bundled local engine. No connection is needed.'}
          </p>
          {current && replacePrompt ? (
            <div className="offline-beastdoku-confirm" role="group" aria-label="Confirm replacing puzzle">
              <p>Replace this unfinished board and its notes? This cannot be undone.</p>
              <div>
                <button
                  className="offline-beastdoku-action is-primary"
                  type="button"
                  onClick={() => void startPuzzle(difficulty)}
                  disabled={busy || hasPendingSave}
                >
                  Replace puzzle
                </button>
                <button className="offline-beastdoku-action" type="button" onClick={() => setReplacePrompt(false)} disabled={busy}>
                  Keep playing
                </button>
              </div>
            </div>
          ) : (
            <button
              className="offline-beastdoku-action is-primary"
              type="button"
              onClick={() => void startPuzzle(difficulty)}
              disabled={busy || hasPendingSave}
            >
              {busy ? 'Preparing puzzle…' : current ? 'Start a new puzzle' : 'Generate local puzzle'}
            </button>
          )}
        </div>
      ) : (
        <div className="offline-beastdoku-main">
          <div className="offline-beastdoku-status" aria-live="polite">
            <span>Puzzle <strong>#{current.number}</strong></span>
            <span>Checks left <strong>{current.checksRemaining}</strong></span>
            <span>{current.board.filter((value) => value !== 0).length} / {totalCells} filled</span>
          </div>

          <div
            role="group"
            className={`offline-beastdoku-board${size === 6 ? ' is-6x6' : ''}`}
            aria-label={`${definition.label} ${size} by ${size} Sudoku board. Use arrow keys to move between cells, then enter a number.`}
            onKeyDown={handleBoardKeyDown}
          >
            {current.board.map((value, index) => {
              const isGiven = current.givens[index] !== 0;
              const notes = current.notes?.[String(index)] ?? [];
              const isSelected = index === selectedCell;
              const isPeer = index !== selectedCell && sharesUnit(index, selectedCell, size);
              const isSameValue = !!value && value === cellSelectedValue;
              const classes = [
                'offline-beastdoku-cell',
                isGiven ? 'is-given' : '',
                isSelected ? 'is-selected' : '',
                isPeer ? 'is-peer' : '',
                isSameValue && !isSelected ? 'is-related' : '',
                current.checkedCorrectCells.includes(index) ? 'is-checked-correct' : '',
                current.checkedIncorrectCells.includes(index) ? 'is-checked-incorrect' : '',
                hasCellConflict(current.board, index, size) ? 'is-conflict' : '',
              ].filter(Boolean).join(' ');
              const row = Math.floor(index / size) + 1;
              const column = (index % size) + 1;
              const cellDescription = isGiven
                ? `Row ${row}, column ${column}, given ${value}`
                : `Row ${row}, column ${column}, ${value ? `value ${value}` : 'empty'}${notes.length ? `, notes ${notes.join(', ')}` : ''}${current.checkedCorrectCells.includes(index) ? ', checked correct' : ''}${current.checkedIncorrectCells.includes(index) ? ', checked incorrect' : ''}`;
              return (
                <button
                  className={classes}
                  type="button"
                  key={index}
                  data-offline-beastdoku-cell={index}
                  aria-label={cellDescription}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedCell(index)}
                  disabled={busy}
                >
                  {value ? (
                    <span className="offline-beastdoku-cell-number">{value}</span>
                  ) : notes.length ? (
                    <span className={`offline-beastdoku-notes${size === 6 ? ' is-6x6' : ''}`} aria-hidden="true">
                      {Array.from({ length: size }, (_, noteIndex) => (
                        <span key={noteIndex}>{notes.includes(noteIndex + 1) ? noteIndex + 1 : ''}</span>
                      ))}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {isCompleted(current) && (
            <div className="offline-beastdoku-complete" role="status">
              <strong>Board complete</strong>
              <p>Your solved board is saved locally. The puzzle solution is never shown during play.</p>
              <div className="offline-beastdoku-reward">
                {current.rewardSettled && current.reward ? (
                  <span>
                    Reward saved · +{current.reward.accountXp.toLocaleString()} XP · +{current.reward.coins.toLocaleString()} Coins
                    {current.reward.levelUpCoins ? ` · +${current.reward.levelUpCoins.toLocaleString()} level-up Coins` : ''}
                  </span>
                ) : (
                  <>
                    <span>Reward pending · +{definition.rewardXp.toLocaleString()} XP · +{definition.rewardCoins.toLocaleString()} Coins</span>
                    <button className="offline-beastdoku-reward-retry" type="button" onClick={retryReward} disabled={busy}>
                      {busy ? 'Saving reward…' : 'Retry reward'}
                    </button>
                  </>
                )}
              </div>
              <button
                className="offline-beastdoku-action is-primary"
                type="button"
                onClick={() => {
                  setShowStart(true);
                  setReplacePrompt(false);
                }}
                disabled={busy || hasPendingSave || !current.rewardSettled}
              >
                Start another puzzle
              </button>
            </div>
          )}

          {!isCompleted(current) && (
            <>
              <div className="offline-beastdoku-controls">
                <div className={`offline-beastdoku-numberpad${size === 6 ? ' is-6x6' : ''}`} role="group" aria-label="Enter a number">
                  {Array.from({ length: size }, (_, index) => index + 1).map((number) => (
                    <button
                      className="offline-beastdoku-number"
                      type="button"
                      key={number}
                      aria-label={`Enter ${number}`}
                      onClick={() => editCell(number)}
                      disabled={!canEdit || current.givens[selectedCell] !== 0}
                    >
                      {number}
                    </button>
                  ))}
                </div>
                <div className="offline-beastdoku-actions">
                  <button
                    className={`offline-beastdoku-action${notesMode ? ' is-on' : ''}`}
                    type="button"
                    aria-pressed={notesMode}
                    onClick={() => setNotesMode((enabled) => !enabled)}
                    disabled={!canEdit || current.board[selectedCell] !== 0}
                  >
                    {notesMode ? 'Notes on' : 'Notes'}
                  </button>
                  <button
                    className="offline-beastdoku-action"
                    type="button"
                    onClick={clearCell}
                    disabled={!canEdit || current.givens[selectedCell] !== 0}
                  >
                    Erase
                  </button>
                  <button
                    className="offline-beastdoku-action is-primary"
                    type="button"
                    onClick={checkEntries}
                    disabled={!canEdit || current.checksRemaining <= 0}
                  >
                    Check entries
                  </button>
                </div>
              </div>
              <p className="offline-beastdoku-hint">
                {notesMode
                  ? 'Notes mode toggles candidates in the selected empty cell.'
                  : 'Select a cell, then tap a number. Keyboard: arrows to move, 1–9 to enter, Backspace to erase.'}
              </p>
              <button
                className="offline-beastdoku-action"
                type="button"
                onClick={() => setReplacePrompt(true)}
                disabled={busy || hasPendingSave}
              >
                Replace unfinished puzzle
              </button>
              {replacePrompt && (
                <div className="offline-beastdoku-confirm" role="group" aria-label="Confirm replacing unfinished puzzle">
                  <p>Replace puzzle #{current.number} and discard its board and notes?</p>
                  <div>
                    <button
                      className="offline-beastdoku-action is-primary"
                      type="button"
                      onClick={() => void startPuzzle(difficulty)}
                      disabled={busy || hasPendingSave}
                    >
                      Confirm replacement
                    </button>
                    <button className="offline-beastdoku-action" type="button" onClick={() => setReplacePrompt(false)} disabled={busy}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {error && !loadFailed && (
        <div className="offline-beastdoku-error" role="alert">
          <p>{error}</p>
          {pendingSaveRef.current && (
            <button className="offline-beastdoku-reward-retry" type="button" onClick={retryPendingSave} disabled={busy}>
              Retry saving puzzle
            </button>
          )}
        </div>
      )}
      <OfflineGameWeeklyLeaderboard
        provider={provider}
        slotId={slot.id}
        game="beastdoku"
        difficulty={difficulty}
        progressRevision={progressRevision}
        onProgress={onProgress}
      />
    </section>
  );
}
