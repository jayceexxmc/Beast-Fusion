import { useCallback, useEffect, useState } from 'react';
import type { OfflineSaveSlot } from './lib/data-providers/contracts';
import type { GameRewardReceipt } from './lib/data-providers/contracts';
import type { SQLiteDataProvider } from './lib/data-providers/sqlite-data-provider';
import {
  CONNECT_FOUR_COLUMNS,
  CONNECT_FOUR_REWARDS,
  connectFourColumnIsOpen,
  type ConnectFourDifficulty,
} from '@workspace/game-engines/connect-four';
import {
  advanceOfflineConnectFour,
  createOfflineConnectFourGame,
  type OfflineConnectFourGame,
  type OfflineConnectFourOutcome,
} from './lib/offline-connect-four-engine';
import { OfflineGameWeeklyLeaderboard } from './OfflineGameWeeklyLeaderboard';

type SavedConnectFourGame = OfflineConnectFourGame & {
  id: string;
  rewardSettled: boolean;
  reward?: GameRewardReceipt;
};

const DIFFICULTIES: ConnectFourDifficulty[] = ['easy', 'normal', 'hard'];
const LABEL: Record<ConnectFourDifficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isSavedGame(value: unknown): value is SavedConnectFourGame {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id ||
    !DIFFICULTIES.includes(value.difficulty as ConnectFourDifficulty) ||
    typeof value.rewardSettled !== 'boolean' || !isRecord(value.position) ||
    !['playing', 'win', 'draw', 'loss'].includes(String(value.outcome))) return false;
  const position = value.position;
  return Array.isArray(position.cells) && position.cells.length === 42 &&
    position.cells.every((cell) => Number.isInteger(cell) && Number(cell) >= 0 && Number(cell) <= 2) &&
    position.red_seat === 1 && position.yellow_seat === 2 &&
    (position.last_column === null ||
      (Number.isInteger(position.last_column) && Number(position.last_column) >= 0 && Number(position.last_column) < CONNECT_FOUR_COLUMNS)) &&
    Array.isArray(position.move_history);
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `connect-four-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function newSeed(): number {
  const value = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(value);
  else value[0] = Math.floor(Math.random() * 0x1_0000_0000);
  return value[0]!;
}

function resultText(outcome: Exclude<OfflineConnectFourOutcome, 'playing'>): string {
  if (outcome === 'win') return 'You connected four and won.';
  if (outcome === 'loss') return 'The bot connected four.';
  return 'The board is full. It’s a draw.';
}

export function OfflineConnectFourPanel({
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
  const [game, setGame] = useState<SavedConnectFourGame | null>(null);
  const [difficulty, setDifficulty] = useState<ConnectFourDifficulty>('normal');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [coinBalance, setCoinBalance] = useState<number | null>(null);

  useEffect(() => {
    let current = true;
    provider.getWalletBalance(slot.id, 'coins')
      .then((balance) => { if (current) setCoinBalance(balance); })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : 'Your local coin balance could not be loaded.');
      });
    return () => { current = false; };
  }, [progressRevision, provider, slot.id]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    provider.loadGameState<SavedConnectFourGame>(slot.id, 'connect-four-offline')
      .then((saved) => {
        if (!current) return;
        if (saved && !isSavedGame(saved)) throw new Error('The saved Connect Four game is damaged. Start another game to replace it.');
        setGame(saved ?? null);
        if (saved) setDifficulty(saved.difficulty);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : 'Connect Four could not be loaded.');
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [provider, slot.id]);

  const settleGame = useCallback(async (finished: SavedConnectFourGame) => {
    if (finished.outcome === 'playing' || finished.rewardSettled) return finished;
    const reward = CONNECT_FOUR_REWARDS[finished.difficulty][finished.outcome];
    const receipt = await provider.settleGameReward({
      slotId: slot.id,
      game: 'connect_four',
      requestId: `offline-connect-four:${finished.id}`,
      outcome: finished.outcome,
      coins: reward.coins,
      accountXp: reward.xp,
      ...(finished.outcome === 'win'
        ? { weeklyBoard: { game: 'connect_four' as const, difficulty: finished.difficulty } }
        : {}),
    });
    const settled = { ...finished, rewardSettled: true, reward: receipt };
    await provider.saveGameState(slot.id, 'connect-four-offline', 1, settled);
    setCoinBalance(receipt.balance);
    setGame(settled);
    onProgress();
    return settled;
  }, [onProgress, provider, slot.id]);

  useEffect(() => {
    if (!game || game.outcome === 'playing' || game.rewardSettled || busy) return;
    void settleGame(game)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'The Connect Four reward could not be saved.'));
  }, [busy, game, settleGame]);

  const startGame = async () => {
    if (busy || loading) return;
    setBusy(true);
    setError('');
    try {
      const next: SavedConnectFourGame = {
        ...createOfflineConnectFourGame(difficulty, newSeed()),
        id: newId(),
        rewardSettled: false,
      };
      await provider.saveGameState(slot.id, 'connect-four-offline', 1, next);
      setGame(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'A new Connect Four game could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const drop = async (column: number) => {
    if (!game || busy || game.outcome !== 'playing') return;
    setBusy(true);
    setError('');
    try {
      const next: SavedConnectFourGame = {
        ...game,
        ...advanceOfflineConnectFour(game, column),
        rewardSettled: false,
        reward: undefined,
      };
      await provider.saveGameState(slot.id, 'connect-four-offline', 1, next);
      setGame(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That move could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const retryReward = () => {
    if (!game || game.outcome === 'playing' || game.rewardSettled || busy) return;
    setBusy(true);
    setError('');
    void settleGame(game)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'The Connect Four reward could not be saved.'))
      .finally(() => setBusy(false));
  };

  const active = game?.outcome === 'playing';

  return (
    <section className="offline-card offline-connect-four" aria-labelledby="offline-connect-four-title">
      <div className="offline-section-heading">
        <div>
          <p className="offline-eyebrow">Minigame · saved on this device</p>
          <h2 id="offline-connect-four-title">Connect Four vs. AI</h2>
        </div>
        <span className="offline-pill">{coinBalance?.toLocaleString() ?? '…'} local coins</span>
      </div>
      <p className="offline-connect-four-intro">
        Drop a red piece into a column to connect four horizontally, vertically, or diagonally. The bot replies locally; both moves save together.
      </p>

      {loading ? <p className="offline-muted">Loading this save slot…</p> : !active ? (
        <div className="offline-connect-four-start">
          {game && game.outcome !== 'playing' && (
            <div className={`offline-checkers-result is-${game.outcome}`} role="status">
              <strong>{resultText(game.outcome)}</strong>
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
            <select value={difficulty} onChange={(event) => setDifficulty(event.target.value as ConnectFourDifficulty)} disabled={busy}>
              {DIFFICULTIES.map((level) => <option key={level} value={level}>{LABEL[level]}</option>)}
            </select>
          </label>
          <button className="offline-primary" type="button" onClick={() => void startGame()} disabled={busy}>
            {busy ? 'Saving…' : game ? 'Start another game' : 'Start Connect Four'}
          </button>
        </div>
      ) : (
        <>
          <div className="offline-connect-four-status" role="status">
            <strong>{busy ? 'Bot is moving…' : 'Your move · Red'}</strong>
            <span>{LABEL[game.difficulty]} · {game.position.move_history?.length ?? 0} moves · autosaved</span>
          </div>
          <div className="offline-connect-four-controls" role="group" aria-label="Choose a column">
            {Array.from({ length: CONNECT_FOUR_COLUMNS }, (_, column) => (
              <button
                key={column}
                type="button"
                className="offline-connect-four-drop"
                aria-label={`Drop a red piece in column ${column + 1}`}
                onClick={() => void drop(column)}
                disabled={busy || !connectFourColumnIsOpen(game.position, column)}
              >
                {column + 1} ↓
              </button>
            ))}
          </div>
          <div className="offline-connect-four-board" role="group" aria-label="Connect Four board">
            {Array.from({ length: 6 }, (_, visualRow) => {
              const row = 5 - visualRow;
              return Array.from({ length: CONNECT_FOUR_COLUMNS }, (_, column) => {
                const cell = game.position.cells[row * CONNECT_FOUR_COLUMNS + column] ?? 0;
                const isLast = game.position.last_column === column &&
                  game.position.move_history?.at(-1)?.row === row;
                return (
                  <div
                    key={`${row}-${column}`}
                    className={`offline-connect-four-cell${isLast ? ' is-last-move' : ''}`}
                    aria-label={`Row ${6 - row}, column ${column + 1}, ${cell === 1 ? 'red' : cell === 2 ? 'yellow' : 'empty'}`}
                  >
                    <span className={`offline-connect-four-piece${cell === 1 ? ' is-red' : cell === 2 ? ' is-yellow' : ''}`} />
                  </div>
                );
              });
            })}
          </div>
          <p className="offline-connect-four-hint">Tap a numbered column above the board to drop a piece.</p>
        </>
      )}

      {error && <p className="offline-error" role="alert">{error}</p>}
      <details className="offline-checkers-rewards">
        <summary>Connect Four rewards</summary>
        <div className="offline-checkers-reward-grid">
          {DIFFICULTIES.map((level) => (
            <div key={level}>
              <strong>{LABEL[level]}</strong>
              <span>Win · {CONNECT_FOUR_REWARDS[level].win.coins} coins / {CONNECT_FOUR_REWARDS[level].win.xp} XP</span>
              <span>Draw · {CONNECT_FOUR_REWARDS[level].draw.coins} coins / {CONNECT_FOUR_REWARDS[level].draw.xp} XP</span>
              <span>Loss · {CONNECT_FOUR_REWARDS[level].loss.coins} coins / {CONNECT_FOUR_REWARDS[level].loss.xp} XP</span>
            </div>
          ))}
        </div>
        <p>Local results do not update online accounts or leaderboards.</p>
      </details>
      <OfflineGameWeeklyLeaderboard
        provider={provider}
        slotId={slot.id}
        game="connect_four"
        difficulty={game?.difficulty ?? difficulty}
        progressRevision={progressRevision}
        onProgress={onProgress}
      />
    </section>
  );
}
