import { useCallback, useEffect, useRef, useState } from 'react';
import {
  blackjackTotal,
  playGame,
  startGame,
  type MiniState,
  type Seat,
} from '@workspace/game-engines';
import type {
  GameRewardReceipt,
  OfflineSaveSlot,
} from './lib/data-providers/contracts';
import type { SQLiteDataProvider } from './lib/data-providers/sqlite-data-provider';
import { OfflineGameWeeklyLeaderboard } from './OfflineGameWeeklyLeaderboard';

type SavedBlackjackRound = {
  id: string;
  state: MiniState;
  bet: number;
  wagerSettled: boolean;
  rewardSettled: boolean;
  reward?: GameRewardReceipt;
};

const MAX_BET = 5_000;
const SEAT: Seat = {
  seat: 0,
  user_id: null,
  username: 'You',
  is_bot: false,
  bet: 0,
  ready: true,
};
const SUIT_SYMBOL: Record<string, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

function newRoundId(): string {
  if (typeof crypto === 'undefined' || !crypto.randomUUID) {
    throw new Error('Secure random numbers are unavailable on this device.');
  }
  return crypto.randomUUID();
}

async function createRound(bet: number): Promise<SavedBlackjackRound> {
  const { OFFLINE_ANIMAL_CATALOG } = await import('./lib/data-providers/offline-animal-catalog');
  const player: Seat = { ...SEAT, bet };
  const animals = OFFLINE_ANIMAL_CATALOG.map((animal) => ({
    name: animal.name,
    element: animal.element,
    shared_image_path: null,
    art_seed: animal.art_seed,
  }));
  return {
    id: newRoundId(),
    state: startGame('blackjack', [player], animals, { reward_version: 4 }),
    bet,
    wagerSettled: false,
    rewardSettled: false,
  };
}

function isSavedRound(value: unknown): value is SavedBlackjackRound {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const round = value as Partial<SavedBlackjackRound>;
  return typeof round.id === 'string' && round.id.length > 0
    && Number.isSafeInteger(round.bet) && Number(round.bet) >= 1 && Number(round.bet) <= MAX_BET
    && typeof round.wagerSettled === 'boolean'
    && typeof round.rewardSettled === 'boolean'
    && Boolean(round.state && typeof round.state === 'object'
      && (round.state as MiniState).game === 'blackjack'
      && Array.isArray((round.state as MiniState).players)
      && (round.state as MiniState).players.length === 1
      && Array.isArray((round.state as MiniState).dealer)
      && Array.isArray((round.state as MiniState).deck));
}

function CardHand({ cards, hiddenIndex = -1 }: { cards: MiniState['dealer']; hiddenIndex?: number }) {
  return (
    <div className="offline-blackjack-cards">
      {cards.map((card, index) => (
        <span
          className={`offline-blackjack-card${card.suit === 'hearts' || card.suit === 'diamonds' ? ' is-red' : ''}${index === hiddenIndex ? ' is-hidden' : ''}`}
          key={card.id}
          aria-label={index === hiddenIndex ? 'Hidden card' : `${card.label} of ${card.suit}`}
        >
          {index === hiddenIndex ? '★' : <>{card.label}<span>{SUIT_SYMBOL[card.suit ?? ''] ?? '•'}</span></>}
        </span>
      ))}
    </div>
  );
}

export function OfflineBlackjackPanel({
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
  const [round, setRound] = useState<SavedBlackjackRound | null>(null);
  const [bet, setBet] = useState(100);
  const [coinBalance, setCoinBalance] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const wagerInFlight = useRef('');
  const rewardInFlight = useRef('');

  const saveRound = useCallback(async (next: SavedBlackjackRound) => {
    await provider.saveGameState(slot.id, 'blackjack-offline', 1, next);
    setRound(next);
  }, [provider, slot.id]);

  const chargeWager = useCallback(async (pending: SavedBlackjackRound) => {
    if (pending.wagerSettled || wagerInFlight.current === pending.id) return;
    wagerInFlight.current = pending.id;
    setBusy(true);
    setError('');
    try {
      const receipt = await provider.applyCurrencyDelta({
        slotId: slot.id,
        currency: 'coins',
        delta: -pending.bet,
        reason: 'blackjack-wager',
        idempotencyKey: `offline-blackjack:${pending.id}:wager`,
      });
      setCoinBalance(receipt.balance);
      const settled = { ...pending, wagerSettled: true };
      await saveRound(settled);
      onProgress();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The Blackjack wager could not be saved.');
    } finally {
      if (wagerInFlight.current === pending.id) wagerInFlight.current = '';
      setBusy(false);
    }
  }, [onProgress, provider, saveRound, slot.id]);

  const settleResult = useCallback(async (finished: SavedBlackjackRound) => {
    if (!finished.wagerSettled || finished.rewardSettled || !finished.state.results?.length
      || rewardInFlight.current === finished.id) return;
    rewardInFlight.current = finished.id;
    setBusy(true);
    setError('');
    try {
      const result = finished.state.results[0]!;
      const weeklyBoard = result.outcome === 'win'
        ? { game: 'blackjack' as const, scoreDelta: result.coins }
        : undefined;
      const receipt = await provider.settleGameReward({
        slotId: slot.id,
        game: 'blackjack',
        requestId: `offline-blackjack:${finished.id}:result`,
        outcome: result.outcome,
        coins: result.coins,
        accountXp: 0,
        ...(weeklyBoard ? { weeklyBoard } : {}),
      });
      setCoinBalance(receipt.balance);
      await saveRound({ ...finished, rewardSettled: true, reward: receipt });
      onProgress();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The Blackjack payout could not be saved.');
    } finally {
      if (rewardInFlight.current === finished.id) rewardInFlight.current = '';
      setBusy(false);
    }
  }, [onProgress, provider, saveRound, slot.id]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void Promise.all([
      provider.loadGameState<unknown>(slot.id, 'blackjack-offline'),
      provider.getWalletBalance(slot.id, 'coins'),
    ]).then(([saved, balance]) => {
      if (!active) return;
      if (saved !== null && !isSavedRound(saved)) {
        throw new Error('The saved Blackjack round is damaged. Start a new round to replace it.');
      }
      setRound(saved as SavedBlackjackRound | null);
      setCoinBalance(balance);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Blackjack could not be loaded.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [progressRevision, provider, slot.id]);

  useEffect(() => {
    if (!round || round.wagerSettled || round.rewardSettled) return;
    void chargeWager(round);
  }, [chargeWager, round]);

  useEffect(() => {
    if (!round?.state.results?.length || round.rewardSettled || !round.wagerSettled) return;
    void settleResult(round);
  }, [round, settleResult]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, []);

  const startRound = async () => {
    if (busy || loading || round && !round.state.results?.length) return;
    if (!Number.isSafeInteger(bet) || bet < 1 || bet > MAX_BET) {
      setError(`Choose a wager from 1 to ${MAX_BET.toLocaleString()} coins.`);
      return;
    }
    if (coinBalance === null || bet > coinBalance) {
      setError('You need enough local coins to cover this wager.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const next = await createRound(bet);
      await saveRound(next);
      await chargeWager(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'A new Blackjack round could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const play = async (action: 'hit' | 'stand') => {
    if (!round || !round.wagerSettled || busy || round.state.results?.length) return;
    if (round.state.reveal_until && Date.parse(round.state.reveal_until) > Date.now()) return;
    setBusy(true);
    setError('');
    try {
      const nextState = playGame(
        round.state,
        [{ ...SEAT, bet: round.bet }],
        0,
        { action, step: round.state.step },
      );
      await saveRound({ ...round, state: nextState });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That Blackjack move could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const player = round?.state.players[0];
  const total = player ? blackjackTotal(player.hand) : 0;
  const dealerTotal = round?.state.results?.length ? blackjackTotal(round.state.dealer) : null;
  const canPlay = !!round && round.wagerSettled && !round.state.results?.length
    && !busy && (!round.state.reveal_until || Date.parse(round.state.reveal_until) <= now);
  const result = round?.state.results?.[0];
  const resultLabel = result?.outcome === 'win'
    ? 'You beat the dealer.'
    : result?.outcome === 'draw'
      ? 'Push — your wager was refunded.'
      : result?.outcome === 'loss'
        ? 'The dealer won this round.'
        : '';

  return (
    <section className="offline-card offline-blackjack" aria-labelledby="offline-blackjack-title">
      <div className="offline-card-heading">
        <div>
          <p className="offline-eyebrow">Offline Android · local dealer</p>
          <h2 id="offline-blackjack-title">Blackjack</h2>
        </div>
        <span className="offline-small-badge">{coinBalance?.toLocaleString() ?? '…'} coins</span>
      </div>
      <p className="offline-muted">
        Play the local dealer. Wins pay 2× your wager including the stake; pushes refund it. Wagers are limited to
        your local coin balance.
      </p>

      {loading ? (
        <p className="offline-muted" role="status">Loading your local table…</p>
      ) : round && !round.wagerSettled ? (
        <div className="offline-blackjack-actions">
          <p className="offline-muted">This saved round is waiting for its wager to be recorded.</p>
          <button className="offline-primary" type="button" onClick={() => void chargeWager(round)} disabled={busy}>
            {busy ? 'Saving wager…' : 'Retry wager'}
          </button>
        </div>
      ) : round ? (
        <>
          <div className="offline-blackjack-table">
            <div className="offline-blackjack-hand">
              <div className="offline-blackjack-hand-title">
                <strong>Dealer</strong>
                <span>{dealerTotal ?? `Showing ${blackjackTotal(round.state.dealer.slice(0, 1))}`}</span>
              </div>
              <CardHand
                cards={round.state.dealer}
                hiddenIndex={round.state.results?.length ? -1 : 1}
              />
            </div>
            <div className="offline-blackjack-hand">
              <div className="offline-blackjack-hand-title">
                <strong>Your hand</strong>
                <span>{total}</span>
              </div>
              <CardHand cards={player?.hand ?? []} />
            </div>
          </div>
          <div className="offline-blackjack-actions">
            <span className="offline-pill">Wager · {round.bet.toLocaleString()} coins</span>
            {!round.state.results?.length ? (
              <div>
                <button className="offline-secondary" type="button" onClick={() => void play('hit')} disabled={!canPlay || total >= 21}>
                  {round.state.reveal_until && Date.parse(round.state.reveal_until) > now ? 'Revealing…' : 'Hit'}
                </button>
                <button className="offline-primary" type="button" onClick={() => void play('stand')} disabled={!canPlay}>
                  Stand
                </button>
              </div>
            ) : (
              <div className={`offline-blackjack-result is-${result?.outcome}`} role="status">
                <strong>{resultLabel}</strong>
                {round.rewardSettled ? (
                  <span>
                    {result?.outcome === 'win' ? `Payout +${result.coins.toLocaleString()} coins` :
                      result?.outcome === 'draw' ? `Refund +${result.coins.toLocaleString()} coins` : 'No payout'}
                    {round.reward?.duplicate ? ' · already saved' : ''}
                  </span>
                ) : (
                  <button className="offline-secondary" type="button" onClick={() => void settleResult(round)} disabled={busy}>
                    {busy ? 'Saving payout…' : 'Retry payout'}
                  </button>
                )}
              </div>
            )}
          </div>
          {!!round.state.results?.length && (
            <label className="offline-field">
              <span>Next wager · 1–{MAX_BET.toLocaleString()} coins</span>
              <input
                type="number"
                min={1}
                max={MAX_BET}
                value={bet}
                onChange={(event) => setBet(Math.floor(Number(event.target.value)))}
                disabled={busy}
              />
            </label>
          )}
          {!!round.state.results?.length && (
            <button className="offline-primary" type="button" onClick={() => void startRound()} disabled={busy || !round.rewardSettled}>
              {busy ? 'Saving…' : 'Deal another hand'}
            </button>
          )}
        </>
      ) : (
        <>
          <label className="offline-field">
            <span>Wager · 1–{MAX_BET.toLocaleString()} coins</span>
            <input
              type="number"
              min={1}
              max={MAX_BET}
              value={bet}
              onChange={(event) => setBet(Math.floor(Number(event.target.value)))}
              disabled={busy}
            />
          </label>
          <button className="offline-primary" type="button" onClick={() => void startRound()} disabled={busy}>
            {busy ? 'Dealing…' : 'Deal'}
          </button>
        </>
      )}

      {error && <p className="offline-error" role="alert">{error}</p>}
      {round?.state.results?.length ? <p className="offline-muted">{round.state.message}</p> : null}
      <OfflineGameWeeklyLeaderboard
        provider={provider}
        slotId={slot.id}
        game="blackjack"
        progressRevision={progressRevision}
        onProgress={onProgress}
      />
    </section>
  );
}
