import { useCallback, useEffect, useState } from 'react';
import { Chess } from 'chess.js';
import type {
  GameRewardReceipt,
  OfflineSaveSlot,
} from './lib/data-providers/contracts';
import type { SQLiteDataProvider } from './lib/data-providers/sqlite-data-provider';
import type { ChessDifficulty, ChessMove, ChessPosition } from './lib/chess-db';
import { advanceOfflineChess } from './lib/offline-chess-engine';
import { OfflineGameWeeklyLeaderboard } from './OfflineGameWeeklyLeaderboard';

type OfflineChessSave = {
  gameId: string;
  difficulty: ChessDifficulty;
  position: ChessPosition;
  rewardSettled: boolean;
  reward: GameRewardReceipt | null;
};

const CHESS_DIFFICULTIES: Array<{ value: ChessDifficulty; label: string }> = [
  { value: 'easy', label: 'Easy' },
  { value: 'normal', label: 'Normal' },
  { value: 'hard', label: 'Hard' },
];

const PIECE_SYMBOLS: Record<string, string> = {
  wp: '♙', wn: '♘', wb: '♗', wr: '♖', wq: '♕', wk: '♔',
  bp: '♟', bn: '♞', bb: '♝', br: '♜', bq: '♛', bk: '♚',
};

const REWARDS: Record<ChessDifficulty, Record<ChessPosition['outcome'], { coins: number; accountXp: number }>> = {
  easy: {
    playing: { coins: 0, accountXp: 0 },
    win: { coins: 25, accountXp: 50 },
    draw: { coins: 12, accountXp: 25 },
    loss: { coins: 5, accountXp: 25 },
    resigned: { coins: 0, accountXp: 0 },
  },
  normal: {
    playing: { coins: 0, accountXp: 0 },
    win: { coins: 50, accountXp: 100 },
    draw: { coins: 25, accountXp: 50 },
    loss: { coins: 5, accountXp: 25 },
    resigned: { coins: 0, accountXp: 0 },
  },
  hard: {
    playing: { coins: 0, accountXp: 0 },
    win: { coins: 100, accountXp: 200 },
    draw: { coins: 50, accountXp: 100 },
    loss: { coins: 5, accountXp: 25 },
    resigned: { coins: 0, accountXp: 0 },
  },
};

function startingPosition(): ChessPosition {
  const chess = new Chess();
  return {
    fen: chess.fen(),
    moves: [],
    turn: 'w',
    check: false,
    legal_moves: chess.moves({ verbose: true }).map((move) => ({
      from: move.from,
      to: move.to,
      ...(move.promotion ? { promotion: move.promotion as ChessMove['promotion'] } : {}),
    })),
    outcome: 'playing',
    reason: '',
    last_move: null,
    captures: [],
  };
}

function squareName(row: number, col: number): string {
  return `${'abcdefgh'[col]}${8 - row}`;
}

function statusText(position: ChessPosition): string {
  if (position.outcome !== 'playing') return position.reason || `Game ${position.outcome}`;
  if (position.check) return position.turn === 'w' ? 'Your king is in check' : 'The bot is in check';
  return position.turn === 'w' ? 'Your move' : 'The bot is moving';
}

export function OfflineChessPanel({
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
  const [game, setGame] = useState<OfflineChessSave | null>(null);
  const [difficulty, setDifficulty] = useState<ChessDifficulty>('normal');
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [coinBalance, setCoinBalance] = useState<number | null>(null);

  const settleFinishedGame = useCallback(async (saved: OfflineChessSave): Promise<OfflineChessSave> => {
    if (saved.position.outcome === 'playing' || saved.rewardSettled) return saved;
    const reward = REWARDS[saved.difficulty][saved.position.outcome];
    const receipt = await provider.settleGameReward({
      slotId: slot.id,
      game: 'chess',
      requestId: `chess:${saved.gameId}:finish`,
      outcome: saved.position.outcome,
      coins: reward.coins,
      accountXp: reward.accountXp,
      ...(saved.position.outcome === 'win'
        ? { weeklyBoard: { game: 'chess' as const, difficulty: saved.difficulty } }
        : {}),
    });
    setCoinBalance(receipt.balance);
    const settled = { ...saved, rewardSettled: true, reward: receipt };
    await provider.saveGameState(slot.id, 'chess-offline', 1, settled);
    onProgress();
    return settled;
  }, [onProgress, provider, slot.id]);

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
    provider.loadGameState<OfflineChessSave>(slot.id, 'chess-offline')
      .then(async (saved) => {
        if (!current) return;
        const restored = saved ? await settleFinishedGame(saved) : null;
        if (current) setGame(restored);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : 'The saved Chess game could not be opened.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, [provider, settleFinishedGame, slot.id]);

  const startGame = () => {
    const next: OfflineChessSave = {
      gameId: globalThis.crypto.randomUUID(),
      difficulty,
      position: startingPosition(),
      rewardSettled: false,
      reward: null,
    };
    setBusy(true);
    setError('');
    void provider.saveGameState(slot.id, 'chess-offline', 1, next)
      .then(() => {
        setGame(next);
        setSelectedSquare(null);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'The new game could not be saved.'))
      .finally(() => setBusy(false));
  };

  const moveTo = (move: ChessMove) => {
    if (!game || game.position.outcome !== 'playing' || busy) return;
    setBusy(true);
    setError('');
    const next = { ...game, position: advanceOfflineChess(game.position, game.difficulty, 'w', move) };
    setSelectedSquare(null);
    void provider.saveGameState(slot.id, 'chess-offline', 1, next)
      .then(async () => {
        setGame(next);
        const settled = await settleFinishedGame(next);
        setGame(settled);
      })
      .catch((cause: unknown) => {
        setGame(next);
        setError(cause instanceof Error ? cause.message : 'That move could not be saved.');
      })
      .finally(() => setBusy(false));
  };

  const selectSquare = (row: number, col: number) => {
    if (!game || game.position.outcome !== 'playing' || busy) return;
    const square = squareName(row, col);
    const chess = new Chess(game.position.fen);
    const piece = chess.get(square as Parameters<typeof chess.get>[0]);
    if (selectedSquare) {
      const matchingMove = game.position.legal_moves.find((move) => move.from === selectedSquare && move.to === square);
      if (matchingMove) {
        moveTo(matchingMove);
        return;
      }
    }
    if (piece?.color === 'w') setSelectedSquare(square);
    else setSelectedSquare(null);
  };

  const retryReward = () => {
    if (!game || busy) return;
    setBusy(true);
    setError('');
    void settleFinishedGame(game)
      .then(setGame)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'The reward could not be saved.'))
      .finally(() => setBusy(false));
  };

  const resignGame = () => {
    if (!game || game.position.outcome !== 'playing' || busy) return;
    setBusy(true);
    setError('');
    const resigned = {
      ...game,
      position: advanceOfflineChess(game.position, game.difficulty, 'w', undefined, true),
    };
    void provider.saveGameState(slot.id, 'chess-offline', 1, resigned)
      .then(async () => {
        setGame(resigned);
        setGame(await settleFinishedGame(resigned));
      })
      .catch((cause: unknown) => {
        setGame(resigned);
        setError(cause instanceof Error ? cause.message : 'The game could not be saved.');
      })
      .finally(() => setBusy(false));
  };

  const board = game ? new Chess(game.position.fen).board() : null;
  const legalTargets = new Set(
    game && selectedSquare
      ? game.position.legal_moves.filter((move) => move.from === selectedSquare).map((move) => move.to)
      : [],
  );

  return (
    <section className="offline-card offline-chess" aria-labelledby="offline-chess-title">
      <div className="offline-card-heading">
        <div>
          <p className="offline-eyebrow">Play fully on this device</p>
          <h2 id="offline-chess-title">Chess vs. AI</h2>
        </div>
        <span className="offline-small-badge">No connection</span>
      </div>
      <p className="offline-chess-intro">
        A local single-player game. Your moves and rewards stay in the selected save.
      </p>
      {error && <div className="offline-error" role="alert">{error}</div>}

      {loading ? (
        <div className="offline-loading" role="status">Loading your local Chess game…</div>
      ) : !game || game.position.outcome !== 'playing' ? (
        <div className="offline-chess-start">
          {game && (
            <div className={`offline-chess-result is-${game.position.outcome}`}>
              <strong>{game.position.outcome === 'win' ? 'You won' : game.position.outcome === 'draw' ? 'Draw' : game.position.outcome === 'resigned' ? 'You resigned' : 'Game over'}</strong>
              <span>{game.position.reason}</span>
              {game.rewardSettled && game.reward && (
                <span>
                  Reward: {game.reward.coins.toLocaleString()} coins · {game.reward.accountXp.toLocaleString()} account XP
                  {game.reward.duplicate ? ' · already saved' : ''}
                </span>
              )}
              {!game.rewardSettled && (
                <button className="offline-secondary" type="button" onClick={retryReward} disabled={busy}>
                  Retry saving reward
                </button>
              )}
            </div>
          )}
          <label className="offline-field">
            <span>Difficulty</span>
            <select value={difficulty} onChange={(event) => setDifficulty(event.target.value as ChessDifficulty)} disabled={busy}>
              {CHESS_DIFFICULTIES.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
            </select>
          </label>
          <button className="offline-primary" type="button" onClick={startGame} disabled={busy}>
            {busy ? 'Saving…' : game ? 'Start another game' : 'Start Chess'}
          </button>
        </div>
      ) : (
        <>
          <div className="offline-chess-status" role="status">
            <strong>{statusText(game.position)}</strong>
            <span>
              {game.difficulty[0]!.toUpperCase() + game.difficulty.slice(1)}
              {' · '}{coinBalance?.toLocaleString() ?? '…'} local coins
              {' · '}Saved after every move
            </span>
          </div>
          <div className="offline-chess-board" role="group" aria-label="Chess board">
            {board?.map((rank, row) => rank.map((piece, col) => {
              const square = squareName(row, col);
              const isSelected = selectedSquare === square;
              const isTarget = legalTargets.has(square);
              const pieceKey = piece ? `${piece.color}${piece.type}` : '';
              return (
                <button
                  className={[
                    'offline-chess-square',
                    (row + col) % 2 === 0 ? 'is-light' : 'is-dark',
                    isSelected ? 'is-selected' : '',
                    isTarget ? 'is-target' : '',
                  ].filter(Boolean).join(' ')}
                  type="button"
                  key={square}
                  onClick={() => selectSquare(row, col)}
                  disabled={busy}
                  aria-label={`${square}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ''}${isTarget ? ', legal move' : ''}`}
                >
                  {piece ? PIECE_SYMBOLS[pieceKey] : ''}
                </button>
              );
            }))}
          </div>
          <div className="offline-chess-footer">
            <span>Move {game.position.moves.length}</span>
            <span>{slot.label}</span>
          </div>
          <button className="offline-secondary" type="button" onClick={resignGame} disabled={busy}>
            Resign match
          </button>
        </>
      )}
      <OfflineGameWeeklyLeaderboard
        provider={provider}
        slotId={slot.id}
        game="chess"
        difficulty={game?.difficulty ?? difficulty}
        progressRevision={progressRevision}
        onProgress={onProgress}
      />
    </section>
  );
}
