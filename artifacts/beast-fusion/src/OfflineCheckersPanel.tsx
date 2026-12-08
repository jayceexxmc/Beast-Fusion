import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OfflineSaveSlot } from './lib/data-providers/contracts';
import type { SQLiteDataProvider } from './lib/data-providers/sqlite-data-provider';
import type { CheckersDifficulty, CheckersPosition } from './lib/checkers-db';
import { advanceOfflineCheckers, createOfflineCheckersPosition } from './lib/offline-checkers-engine';
import type { GameRewardReceipt } from './lib/data-providers/contracts';
import { OfflineGameWeeklyLeaderboard } from './OfflineGameWeeklyLeaderboard';

type SavedCheckersGame = {
  id: string;
  difficulty: CheckersDifficulty;
  position: CheckersPosition;
  rewardSettled: boolean;
  reward?: GameRewardReceipt;
};

type Reward = { coins: number; accountXp: number };
type Outcome = Exclude<CheckersPosition['outcome'], 'playing'>;

const DIFFICULTIES: CheckersDifficulty[] = ['easy', 'normal', 'hard'];
const DIFFICULTY_LABEL: Record<CheckersDifficulty, string> = {
  easy: 'Easy',
  normal: 'Normal',
  hard: 'Hard',
};
const REWARDS: Record<CheckersDifficulty, Record<Outcome, Reward>> = {
  easy: {
    win: { coins: 25, accountXp: 50 },
    draw: { coins: 12, accountXp: 25 },
    loss: { coins: 5, accountXp: 25 },
    resigned: { coins: 0, accountXp: 0 },
  },
  normal: {
    win: { coins: 50, accountXp: 100 },
    draw: { coins: 25, accountXp: 50 },
    loss: { coins: 5, accountXp: 25 },
    resigned: { coins: 0, accountXp: 0 },
  },
  hard: {
    win: { coins: 400, accountXp: 800 },
    draw: { coins: 200, accountXp: 400 },
    loss: { coins: 10, accountXp: 50 },
    resigned: { coins: 0, accountXp: 0 },
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isSavedGame(value: unknown): value is SavedCheckersGame {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id ||
    !DIFFICULTIES.includes(value.difficulty as CheckersDifficulty) ||
    typeof value.rewardSettled !== 'boolean' || !isRecord(value.position)) return false;
  const position = value.position;
  return Array.isArray(position.board) && position.board.length === 64 &&
    position.board.every((piece) => Number.isInteger(piece) && Number(piece) >= 0 && Number(piece) <= 4) &&
    (position.turn === 'r' || position.turn === 'b') &&
    Array.isArray(position.legal_moves) && Array.isArray(position.moves) &&
    isRecord(position.repetitions) && Number.isInteger(position.quiet) && Number(position.quiet) >= 0 &&
    ['playing', 'win', 'loss', 'draw', 'resigned'].includes(String(position.outcome)) &&
    typeof position.reason === 'string';
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `checkers-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function hasPrefix(path: number[], prefix: number[]): boolean {
  return prefix.length <= path.length && prefix.every((square, index) => path[index] === square);
}

function equalPath(a: number[], b: number[]): boolean {
  return a.length === b.length && hasPrefix(a, b);
}

function squareName(index: number): string {
  return `${'abcdefgh'[index % 8]}${8 - Math.floor(index / 8)}`;
}

function pieceName(piece: number): string {
  if (!piece) return 'empty';
  const color = piece % 2 ? 'red' : 'black';
  return `${color} ${piece > 2 ? 'king' : 'piece'}`;
}

function resultText(outcome: Outcome): string {
  if (outcome === 'win') return 'You won the board.';
  if (outcome === 'loss') return 'The bot won this game.';
  if (outcome === 'draw') return 'Drawn game.';
  return 'You resigned. No rewards were added.';
}

export function OfflineCheckersPanel({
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
  const [game, setGame] = useState<SavedCheckersGame | null>(null);
  const [difficulty, setDifficulty] = useState<CheckersDifficulty>('normal');
  const [selection, setSelection] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [coinBalance, setCoinBalance] = useState<number | null>(null);
  const settlingGameId = useRef<string | null>(null);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void (async () => {
      try {
        const [saved, balance] = await Promise.all([
          provider.loadGameState<SavedCheckersGame>(slot.id, 'checkers-offline'),
          provider.getWalletBalance(slot.id, 'coins'),
        ]);
        if (!current) return;
        setCoinBalance(balance);
        if (saved) {
          if (!isSavedGame(saved)) throw new Error('The saved Checkers game is damaged. Start a new game to replace it.');
          setGame(saved);
          setDifficulty(saved.difficulty);
        } else {
          setGame(null);
        }
      } catch (cause) {
        if (current) setError(cause instanceof Error ? cause.message : 'Checkers could not be loaded.');
      } finally {
        if (current) setLoading(false);
      }
    })();
    return () => { current = false; };
  }, [progressRevision, provider, slot.id]);

  const saveGame = useCallback(async (next: SavedCheckersGame) => {
    await provider.saveGameState(slot.id, 'checkers-offline', 1, next);
    setGame(next);
  }, [provider, slot.id]);

  const settleFinishedGame = useCallback(async (finished: SavedCheckersGame) => {
    const outcome = finished.position.outcome as Outcome;
    const reward = REWARDS[finished.difficulty][outcome];
    const receipt = await provider.settleGameReward({
      slotId: slot.id,
      game: 'checkers',
      requestId: `offline-checkers:${finished.id}`,
      outcome,
      coins: reward.coins,
      accountXp: reward.accountXp,
      ...(outcome === 'win'
        ? { weeklyBoard: { game: 'checkers' as const, difficulty: finished.difficulty } }
        : {}),
    });
    setCoinBalance(receipt.balance);
    const settled = { ...finished, rewardSettled: true, reward: receipt };
    await provider.saveGameState(slot.id, 'checkers-offline', 1, settled);
    setGame(settled);
    onProgress();
  }, [onProgress, provider, slot.id]);

  useEffect(() => {
    if (!game || game.position.outcome === 'playing' || game.rewardSettled ||
      settlingGameId.current === game.id) return;
    settlingGameId.current = game.id;
    void settleFinishedGame(game)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'The Checkers reward could not be saved.'))
      .finally(() => {
        if (settlingGameId.current === game.id) settlingGameId.current = null;
      });
  }, [game, settleFinishedGame]);

  const legal = game?.position.legal_moves ?? [];
  const available = useMemo(
    () => selection.length ? legal.filter((move) => hasPrefix(move.path, selection)) : legal,
    [legal, selection],
  );
  const starts = useMemo(() => new Set(legal.map((move) => move.path[0])), [legal]);
  const nextSquares = useMemo(
    () => new Set(available.map((move) => move.path[selection.length]).filter((square) => square !== undefined)),
    [available, selection.length],
  );
  const busyMoves = game?.position.moves.length ?? 0;

  const startGame = async () => {
    if (busy || loading) return;
    setBusy(true);
    setError('');
    setSelection([]);
    try {
      const next: SavedCheckersGame = {
        id: newId(),
        difficulty,
        position: createOfflineCheckersPosition(),
        rewardSettled: false,
      };
      await provider.saveGameState(slot.id, 'checkers-offline', 1, next);
      setGame(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'A new Checkers game could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const moveTo = async (path: number[]) => {
    if (!game || busy || game.position.outcome !== 'playing') return;
    setBusy(true);
    setError('');
    setSelection([]);
    try {
      const next: SavedCheckersGame = {
        ...game,
        position: advanceOfflineCheckers(game.position, path, game.difficulty, 'r'),
        rewardSettled: false,
        reward: undefined,
      };
      await provider.saveGameState(slot.id, 'checkers-offline', 1, next);
      setGame(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That move could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const clickSquare = (index: number) => {
    if (!game || busy || game.position.outcome !== 'playing') return;
    if (selection.length && nextSquares.has(index)) {
      const nextPath = [...selection, index];
      const fullMove = available.find((move) => equalPath(move.path, nextPath));
      if (fullMove) {
        void moveTo(fullMove.path);
        return;
      }
      setSelection(nextPath);
      return;
    }
    setSelection(starts.has(index) ? [index] : []);
  };

  const resign = async () => {
    if (!game || busy || game.position.outcome !== 'playing') return;
    setBusy(true);
    setError('');
    setSelection([]);
    try {
      await saveGame({
        ...game,
        position: {
          ...game.position,
          outcome: 'resigned',
          reason: 'You resigned. No rewards are added.',
          legal_moves: [],
        },
        rewardSettled: false,
        reward: undefined,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The game could not be resigned.');
    } finally {
      setBusy(false);
    }
  };

  const retryReward = () => {
    if (!game || game.position.outcome === 'playing' || game.rewardSettled || busy) return;
    setBusy(true);
    setError('');
    void settleFinishedGame(game)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'The Checkers reward could not be saved.'))
      .finally(() => setBusy(false));
  };

  const active = game?.position.outcome === 'playing';
  const board = game?.position.board ?? [];
  const lastMove = game?.position.moves.at(-1);

  return (
    <section className="offline-card offline-checkers" aria-labelledby="offline-checkers-title">
      <div className="offline-section-heading">
        <div>
          <p className="offline-eyebrow">Minigame · saved on this device</p>
          <h2 id="offline-checkers-title">Checkers vs. AI</h2>
        </div>
        <span className="offline-pill">{coinBalance?.toLocaleString() ?? '…'} local coins</span>
      </div>
      <p className="offline-checkers-intro">
        American Checkers against a local bot. Tap a red piece, then a highlighted square. Captures are mandatory, jump chains must be completed, and the board saves after every turn.
      </p>

      {loading ? <p className="offline-muted">Loading this save slot…</p> : !active ? (
        <div className="offline-checkers-start">
          {game && game.position.outcome !== 'playing' && (
            <div className={`offline-checkers-result is-${game.position.outcome}`} role="status">
              <strong>{resultText(game.position.outcome as Outcome)}</strong>
              <span>{game.position.reason || 'Game finished.'}</span>
              {game.rewardSettled && game.reward && (
                <span>+{game.reward.coins.toLocaleString()} coins · +{game.reward.accountXp.toLocaleString()} account XP</span>
              )}
              {!game.rewardSettled && (
                <button className="offline-secondary" type="button" onClick={retryReward} disabled={busy}>
                  {busy ? 'Saving reward…' : 'Retry reward save'}
                </button>
              )}
            </div>
          )}
          <label className="offline-field">
            <span>Bot difficulty</span>
            <select value={difficulty} onChange={(event) => setDifficulty(event.target.value as CheckersDifficulty)} disabled={busy}>
              {DIFFICULTIES.map((level) => <option key={level} value={level}>{DIFFICULTY_LABEL[level]}</option>)}
            </select>
          </label>
          <button className="offline-primary" type="button" onClick={() => void startGame()} disabled={busy}>
            {busy ? 'Saving…' : game ? 'Start another game' : 'Start Checkers'}
          </button>
        </div>
      ) : (
        <>
          <div className="offline-checkers-status" role="status">
            <strong>{busy ? 'Bot is moving…' : selection.length ? 'Choose a highlighted landing square' : 'Your move · Red'}</strong>
            <span>{DIFFICULTY_LABEL[game.difficulty]} · {busyMoves} moves · autosaved</span>
          </div>
          <div className="offline-checkers-board" role="group" aria-label="Checkers board. You play red.">
            {Array.from({ length: 64 }, (_, index) => {
              const row = Math.floor(index / 8);
              const dark = (row + index % 8) % 2 === 1;
              const piece = board[index] ?? 0;
              const selected = selection.at(-1) === index;
              const isTarget = nextSquares.has(index);
              const isLast = !!lastMove && (lastMove.path.includes(index) || lastMove.captures.includes(index));
              return (
                <button
                  key={index}
                  type="button"
                  className={`offline-checkers-square ${dark ? 'is-dark' : 'is-light'}${selected ? ' is-selected' : ''}${isTarget ? ' is-target' : ''}${isLast ? ' is-last-move' : ''}`}
                  aria-label={`${squareName(index)}, ${pieceName(piece)}${isTarget ? ', legal move' : ''}`}
                  aria-pressed={selected}
                  onClick={() => clickSquare(index)}
                  disabled={busy || !dark}
                >
                  {piece !== 0 && (
                    <span className={`offline-checkers-piece ${piece % 2 ? 'is-red' : 'is-black'}`}>
                      {piece >= 3 ? <span aria-label="king">♛</span> : null}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="offline-checkers-actions">
            <span>Red {board.filter((piece) => piece === 1 || piece === 3).length} · Black {board.filter((piece) => piece === 2 || piece === 4).length}</span>
            <button className="offline-secondary" type="button" onClick={() => void resign()} disabled={busy}>Resign game</button>
          </div>
        </>
      )}

      {error && <p className="offline-error" role="alert">{error}</p>}
      <details className="offline-checkers-rewards">
        <summary>Checkers rewards</summary>
        <div className="offline-checkers-reward-grid">
          {DIFFICULTIES.map((level) => (
            <div key={level}>
              <strong>{DIFFICULTY_LABEL[level]}</strong>
              <span>Win · {REWARDS[level].win.coins} coins / {REWARDS[level].win.accountXp} XP</span>
              <span>Draw · {REWARDS[level].draw.coins} coins / {REWARDS[level].draw.accountXp} XP</span>
              <span>Loss · {REWARDS[level].loss.coins} coins / {REWARDS[level].loss.accountXp} XP</span>
            </div>
          ))}
        </div>
        <p>Resigning gives no reward. Local progress never updates the online account or leaderboard.</p>
      </details>
      <OfflineGameWeeklyLeaderboard
        provider={provider}
        slotId={slot.id}
        game="checkers"
        difficulty={game?.difficulty ?? difficulty}
        progressRevision={progressRevision}
        onProgress={onProgress}
      />
    </section>
  );
}
