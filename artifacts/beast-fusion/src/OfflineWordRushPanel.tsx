import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OfflineSaveSlot } from './lib/data-providers/contracts';
import type { SQLiteDataProvider } from './lib/data-providers/sqlite-data-provider';
import {
  calculateWordRushReward,
  findAllWordRushWords,
  isWordRushDictionaryWord,
  wordRushIndexesAreAdjacent,
} from '@workspace/game-engines/word-rush';
import {
  addOfflineWordRushTile,
  calculateOfflineWordRushCoins,
  clearOfflineWordRushBoard,
  createOfflineWordRushRound,
  offlineWordRushBoardCleared,
  offlineWordRushDraft,
  refreshOfflineWordRushBoard,
  submitOfflineWordRushWord,
} from './lib/offline-word-rush-engine';
import type { OfflineWordRushRound } from './lib/offline-word-rush-engine';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isSavedRound(value: unknown): value is OfflineWordRushRound {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id ||
    !Array.isArray(value.board) || value.board.length !== 36 ||
    !value.board.every((letter) => typeof letter === 'string' && /^[A-Z]$/.test(letter)) ||
    !Number.isSafeInteger(value.startedAt) || !Number.isInteger(value.durationSeconds) ||
    value.durationSeconds !== 120 || !Array.isArray(value.foundWords) ||
    value.foundWords.length > 10000 || !Array.isArray(value.currentBoardWords) ||
    !Array.isArray(value.draftPath) || !Number.isInteger(value.clearedBoardCount) ||
    Number(value.clearedBoardCount) < 0 || typeof value.manualRefreshUsed !== 'boolean' ||
    typeof value.rewardSettled !== 'boolean') return false;
  const foundWords = value.foundWords as unknown[];
  const currentBoardWords = value.currentBoardWords as unknown[];
  const draftPath = value.draftPath as unknown[];
  if (!foundWords.every((word) => typeof word === 'string' && isWordRushDictionaryWord(word))) return false;
  if (!currentBoardWords.every((word) => typeof word === 'string' &&
    isWordRushDictionaryWord(word) && foundWords.includes(word))) return false;
  if (!draftPath.every((index) => Number.isInteger(index) && Number(index) >= 0 && Number(index) < 36)) return false;
  if (new Set(draftPath).size !== draftPath.length ||
    draftPath.some((index, position) => position > 0 &&
      !wordRushIndexesAreAdjacent(Number(draftPath[position - 1]), Number(index), 6))) return false;
  if (value.finishedAt !== undefined && !Number.isSafeInteger(value.finishedAt)) return false;
  if (value.finalCoins !== undefined && (!Number.isSafeInteger(value.finalCoins) || Number(value.finalCoins) < 0)) return false;
  if (value.reward !== undefined && (!isRecord(value.reward) ||
    !Number.isSafeInteger(value.reward.balance) || Number(value.reward.balance) < 0 ||
    !Number.isSafeInteger(value.reward.coins) || Number(value.reward.coins) < 0 ||
    typeof value.reward.duplicate !== 'boolean')) return false;
  return true;
}

function newRoundId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `word-rush-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function formatTime(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function makeAccessibleLetter(letter: string): string {
  return letter === 'Q' ? 'Q' : letter;
}

export function OfflineWordRushPanel({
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
  const [game, setGame] = useState<OfflineWordRushRound | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [coinBalance, setCoinBalance] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const finishRef = useRef<string | null>(null);
  const settleRef = useRef<string | null>(null);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void (async () => {
      try {
        const [saved, balance] = await Promise.all([
          provider.loadGameState<OfflineWordRushRound>(slot.id, 'word-rush-offline'),
          provider.getWalletBalance(slot.id, 'coins'),
        ]);
        if (!current) return;
        if (saved && !isSavedRound(saved)) throw new Error('The saved Word Rush round is damaged. Start a new round to replace it.');
        setGame(saved);
        setCoinBalance(balance);
        setNow(Date.now());
      } catch (cause) {
        if (current) setError(cause instanceof Error ? cause.message : 'Word Rush could not be loaded.');
      } finally {
        if (current) setLoading(false);
      }
    })();
    return () => { current = false; };
  }, [progressRevision, provider, slot.id]);

  const saveRound = useCallback(async (next: OfflineWordRushRound) => {
    await provider.saveGameState(slot.id, 'word-rush-offline', 1, next);
    setGame(next);
  }, [provider, slot.id]);

  const deadline = game ? game.startedAt + game.durationSeconds * 1000 : 0;
  const remaining = game && game.finishedAt === undefined
    ? Math.max(0, Math.ceil((deadline - now) / 1000))
    : 0;
  const draft = game ? offlineWordRushDraft(game) : '';
  const score = useMemo(
    () => game ? calculateWordRushReward(game.foundWords) : null,
    [game?.foundWords],
  );
  const possibleWords = useMemo(
    () => game ? findAllWordRushWords(game.board, 6) : [],
    [game?.board],
  );
  const boardCleared = useMemo(
    () => Boolean(game && offlineWordRushBoardCleared(game, possibleWords)),
    [game?.currentBoardWords, game?.board, possibleWords],
  );
  const currentCoins = useMemo(
    () => game ? calculateOfflineWordRushCoins(game, possibleWords) : 0,
    [game?.foundWords, game?.currentBoardWords, game?.clearedBoardCount, possibleWords],
  );

  const settleFinishedRound = useCallback(async (finished: OfflineWordRushRound) => {
    const coins = finished.finalCoins ?? calculateOfflineWordRushCoins(finished);
    const currencyReceipt = coins > 0
      ? await provider.applyCurrencyDelta({
        slotId: slot.id,
        currency: 'coins',
        delta: coins,
        reason: 'word-rush',
        idempotencyKey: `offline-word-rush:${finished.id}`,
      })
      : { balance: await provider.getWalletBalance(slot.id, 'coins'), duplicate: false };
    const receipt = {
      balance: currencyReceipt.balance,
      coins,
      duplicate: currencyReceipt.duplicate,
    };
    const settled: OfflineWordRushRound = {
      ...finished,
      finalCoins: coins,
      rewardSettled: true,
      reward: receipt,
    };
    await provider.saveGameState(slot.id, 'word-rush-offline', 1, settled);
    setCoinBalance(receipt.balance);
    setGame(settled);
    onProgress();
  }, [onProgress, provider, slot.id]);

  useEffect(() => {
    if (!game?.finishedAt || game.rewardSettled || settleRef.current === game.id) return;
    settleRef.current = game.id;
    setBusy(true);
    void settleFinishedRound(game)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Word Rush rewards could not be saved.'))
      .finally(() => {
        if (settleRef.current === game.id) settleRef.current = null;
        setBusy(false);
      });
  }, [game, settleFinishedRound]);

  useEffect(() => {
    if (!game || game.finishedAt !== undefined) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [game?.id, game?.finishedAt]);

  const finishRound = useCallback(async (round: OfflineWordRushRound) => {
    if (round.finishedAt !== undefined || finishRef.current === round.id) return;
    finishRef.current = round.id;
    setBusy(true);
    setError('');
    const finished: OfflineWordRushRound = {
      ...round,
      draftPath: [],
      finishedAt: Date.now(),
      finalCoins: calculateOfflineWordRushCoins(round),
      rewardSettled: false,
    };
    try {
      await saveRound(finished);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The round result could not be saved.');
    } finally {
      finishRef.current = null;
      setBusy(false);
    }
  }, [saveRound]);

  useEffect(() => {
    if (game && game.finishedAt === undefined && remaining === 0 && !loading && !busy) {
      void finishRound(game);
    }
  }, [busy, finishRound, game, loading, remaining]);

  const startRound = async () => {
    if (busy || loading) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const next = createOfflineWordRushRound(newRoundId());
      await saveRound(next);
      setNow(Date.now());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'A new Word Rush round could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const selectTile = async (index: number) => {
    if (!game || game.finishedAt !== undefined || remaining === 0 || busy) return;
    const next = addOfflineWordRushTile(game, index);
    if (next === game) return;
    setBusy(true);
    setError('');
    try {
      await saveRound(next);
      setMessage('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your tile selection could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const clearPath = async () => {
    if (!game || busy || game.finishedAt !== undefined) return;
    setBusy(true);
    try {
      await saveRound({ ...game, draftPath: [] });
      setMessage('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The current word could not be cleared.');
    } finally {
      setBusy(false);
    }
  };

  const submitWord = async () => {
    if (!game || busy || game.finishedAt !== undefined || remaining === 0) return;
    const submitted = submitOfflineWordRushWord(game, possibleWords);
    if (!submitted.ok) {
      setMessage(submitted.reason === 'too-short'
        ? 'Words need at least three letters.'
        : submitted.reason === 'invalid-word'
          ? 'That word is not in the built-in dictionary.'
          : 'You already found that word on this board.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await saveRound(submitted.round);
      setMessage(submitted.boardCleared
        ? 'All possible words found. Clear this board to earn the round bonus.'
        : submitted.alreadyCounted
          ? `“${submitted.word.toUpperCase()}” was already counted; it still helps clear this board.`
          : `Found “${submitted.word.toUpperCase()}” · ${calculateWordRushReward([submitted.word]).totalCoins} coins pending.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The word could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const clearBoard = async () => {
    if (!game || busy || game.finishedAt !== undefined || remaining === 0 || !boardCleared) return;
    const next = clearOfflineWordRushBoard(game, Math.random, possibleWords);
    if (!next) return;
    setBusy(true);
    setError('');
    try {
      await saveRound(next);
      setMessage('Board cleared. Your one-time 1,000-coin bonus will be added when the round ends.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The next board could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const refreshBoard = async () => {
    if (!game || busy || game.finishedAt !== undefined || remaining === 0) return;
    const next = refreshOfflineWordRushBoard(game);
    if (!next) return;
    setBusy(true);
    setError('');
    try {
      await saveRound(next);
      setMessage('Fresh board ready. Your round timer keeps running.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The fresh board could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const retryReward = () => {
    if (!game?.finishedAt || game.rewardSettled || busy) return;
    setBusy(true);
    setError('');
    void settleFinishedRound(game)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Word Rush rewards could not be saved.'))
      .finally(() => setBusy(false));
  };

  return (
    <section className="offline-card offline-word-rush" aria-labelledby="offline-word-rush-title">
      <div className="offline-section-heading">
        <div>
          <p className="offline-eyebrow">Minigame · saved on this device</p>
          <h2 id="offline-word-rush-title">Word Rush</h2>
        </div>
        <span className="offline-pill">{coinBalance?.toLocaleString() ?? '…'} local coins</span>
      </div>
      <p className="offline-word-rush-intro">
        Find unique words by tapping adjacent letters on a 6×6 board. The built-in dictionary and 120-second round work without an internet connection.
      </p>

      {loading ? <p className="offline-muted">Loading this save slot…</p> : !game || game.finishedAt !== undefined ? (
        <div className="offline-word-rush-start">
          {game?.finishedAt !== undefined && (
            <div className="offline-checkers-result is-win" role="status">
              <strong>{game.foundWords.length.toLocaleString()} words · {game.rewardSettled ? `+${(game.reward?.coins ?? game.finalCoins ?? 0).toLocaleString()} coins` : 'saving reward…'}</strong>
              <span>Words and round rewards stay in this local save slot.</span>
              {!game.rewardSettled && (
                <button className="offline-secondary" type="button" onClick={retryReward} disabled={busy}>
                  {busy ? 'Saving reward…' : 'Retry reward save'}
                </button>
              )}
            </div>
          )}
          <button className="offline-primary" type="button" onClick={() => void startRound()} disabled={busy || Boolean(game && !game.rewardSettled)}>
            {busy ? 'Saving…' : game ? 'Start another round' : 'Start Word Rush'}
          </button>
        </div>
      ) : (
        <>
          <div className="offline-word-rush-status" role="group" aria-label="Word Rush round progress">
            <strong role="timer" aria-label={`${formatTime(remaining)} remaining`}>{formatTime(remaining)} remaining</strong>
            <span>{game.foundWords.length} unique words · {game.currentBoardWords.length}/{possibleWords.length} on this board</span>
          </div>

          <div className="offline-word-rush-board" role="group" aria-label="Word Rush letter board. Tap adjacent letters to form a word.">
            {game.board.map((letter, index) => {
              const pathPosition = game.draftPath.indexOf(index);
              return (
                <button
                  key={index}
                  type="button"
                  className={`offline-word-rush-tile${pathPosition >= 0 ? ' is-selected' : ''}`}
                  aria-label={`${makeAccessibleLetter(letter)}, row ${Math.floor(index / 6) + 1}, column ${index % 6 + 1}${pathPosition >= 0 ? `, letter ${pathPosition + 1} in word` : ''}`}
                  aria-pressed={pathPosition >= 0}
                  data-testid={`offline-word-rush-tile-${index}`}
                  onClick={() => void selectTile(index)}
                  disabled={busy || remaining === 0}
                >
                  {letter}
                  {pathPosition >= 0 && <span className="offline-word-rush-step">{pathPosition + 1}</span>}
                </button>
              );
            })}
          </div>

          <div className="offline-word-rush-compose">
            <div>
              <span>Current word</span>
              <strong>{draft ? draft.toUpperCase() : 'Tap letters'}</strong>
            </div>
            <div className="offline-word-rush-actions">
              <button className="offline-secondary" type="button" onClick={() => void clearPath()} disabled={busy || !game.draftPath.length}>Clear</button>
              <button className="offline-primary" type="button" onClick={() => void submitWord()} disabled={busy || game.draftPath.length < 3 || remaining === 0}>Submit</button>
            </div>
          </div>

          {message && <p className="offline-word-rush-message" role="status">{message}</p>}

          <div className="offline-word-rush-actions">
            <button className="offline-secondary" type="button" onClick={() => void clearBoard()} disabled={busy || !boardCleared || remaining === 0}>Clear board and continue</button>
            <button className="offline-secondary" type="button" onClick={() => void refreshBoard()} disabled={busy || game.manualRefreshUsed || boardCleared || remaining === 0}>Refresh once</button>
          </div>

          {score && (
            <details className="offline-word-rush-score">
            <summary>Current reward · {currentCoins.toLocaleString()} coins</summary>
              <p>{score.lengthCoins.toLocaleString()} length coins + {score.wordBonusCoins.toLocaleString()} word coins + {score.fiveWordBonusCoins.toLocaleString()} five-word bonuses{game.clearedBoardCount > 0 ? ' + 1,000 full-board bonus' : ''}. Rewards are credited when the timer ends.</p>
            </details>
          )}
        </>
      )}

      {error && <p className="offline-error" role="alert">{error}</p>}
      {!game?.finishedAt && (
        <details className="offline-word-rush-score">
          <summary>Word Rush rules and rewards</summary>
          <p>Find unique dictionary words of three or more letters. Each word gives its length-based coin score plus 2 coins; every five words adds 10 coins. Clearing every possible word on a board grants a one-time 1,000-coin round bonus. No account XP is awarded by the online rules.</p>
        </details>
      )}
    </section>
  );
}

