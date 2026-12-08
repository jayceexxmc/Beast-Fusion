import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  OfflineCollectionCard,
  OfflineDataProvider,
  OfflineDeck,
  OfflineSaveSlot,
} from './lib/data-providers/contracts';
import {
  randomLegalDeck,
  validateDeck,
  type RuleCard,
} from './lib/deck-rules';
import { ProceduralArt } from './components/card-traits';
import { accountLevelForXp } from './lib/account-level';
import {
  advanceOfflineArenaGame,
  calculateOfflineArenaSettlement,
  continueOfflineArenaGame,
  createOfflineArenaGame,
  OFFLINE_ARENA_LEVEL_UP_COINS,
  OFFLINE_ARENA_OPENING_HAND,
  OFFLINE_ARENA_TURNS,
  type OfflineArenaCard,
  type OfflineArenaGame,
  type OfflineArenaOutcome,
  type OfflineArenaSettlement,
} from './lib/offline-arena-engine';

const ACTIVE_MATCH_KEY = 'offline-arena-active-match';
const ARENA_HISTORY_KEY = 'offline-arena-history';
const ARENA_STATE_VERSION = 1;

type LocalArenaHistoryItem = {
  matchId: string;
  deckName: string;
  botName: string;
  outcome: OfflineArenaOutcome;
  scores: [number, number];
  coins: number;
  accountXp: number;
  completedAt: string;
};

type LocalArenaHistory = {
  currentWinStreak: number;
  results: LocalArenaHistoryItem[];
};

type Props = {
  provider: OfflineDataProvider;
  slot: OfflineSaveSlot;
  collectionCards: OfflineCollectionCard[];
  decks: OfflineDeck[];
  imageUrls: Record<string, string>;
  loading: boolean;
  onProgress: () => void;
};

const emptyHistory: LocalArenaHistory = { currentWinStreak: 0, results: [] };
const BOT_NAMES = ['The Trailblazer', 'The Strategist', 'The Challenger'];
const VALID_ELEMENTS = new Set(['Air', 'Water', 'Earth']);

function recordText(record: Record<string, unknown>, key: string, fallback = ''): string {
  return typeof record[key] === 'string' ? record[key] as string : fallback;
}

function toArenaCard(entry: OfflineCollectionCard): OfflineArenaCard | null {
  const card = entry.card;
  const element = recordText(card, 'element');
  const power = Number(card.power);
  if (!VALID_ELEMENTS.has(element) || !Number.isSafeInteger(power) || power < 0 || power > 10) return null;
  const secondary = recordText(card, 'secondary_element') || null;
  const tertiary = recordText(card, 'tertiary_element') || null;
  return {
    id: entry.card_id,
    name: recordText(card, 'shared_name') || recordText(card, 'name', 'Unnamed card'),
    element,
    secondary_element: secondary && VALID_ELEMENTS.has(secondary) ? secondary : null,
    tertiary_element: tertiary && VALID_ELEMENTS.has(tertiary) ? tertiary : null,
    category: recordText(card, 'category', 'Animal'),
    rarity: recordText(card, 'rarity') || null,
    power,
    species: recordText(card, 'species') || recordText(card, 'name'),
    artSeed: typeof card.art_seed === 'number' && Number.isFinite(card.art_seed) ? card.art_seed : null,
  };
}

function toRuleCard(card: OfflineArenaCard, copies: number): RuleCard {
  return {
    id: card.id,
    name: card.name,
    power: card.power,
    copies,
    rarity: card.rarity,
    tertiary_element: card.tertiary_element,
  };
}

function isHistory(value: unknown): value is LocalArenaHistory {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const history = value as Partial<LocalArenaHistory>;
  return Number.isSafeInteger(history.currentWinStreak)
    && (history.currentWinStreak ?? -1) >= 0
    && Array.isArray(history.results)
    && history.results.every((item) => !!item
      && typeof item.matchId === 'string'
      && typeof item.deckName === 'string'
      && typeof item.botName === 'string'
      && (item.outcome === 'win' || item.outcome === 'loss' || item.outcome === 'draw')
      && Array.isArray(item.scores) && item.scores.length === 2
      && item.scores.every((score) => Number.isSafeInteger(score) && score >= 0)
      && Number.isSafeInteger(item.coins) && item.coins >= 0
      && Number.isSafeInteger(item.accountXp) && item.accountXp >= 0
      && typeof item.completedAt === 'string' && Number.isFinite(Date.parse(item.completedAt)));
}

function isArenaCard(value: unknown): value is OfflineArenaCard {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const card = value as Partial<OfflineArenaCard>;
  return typeof card.id === 'string'
    && typeof card.name === 'string'
    && typeof card.element === 'string' && VALID_ELEMENTS.has(card.element)
    && Number.isSafeInteger(card.power) && (card.power ?? -1) >= 0 && (card.power ?? 11) <= 10
    && typeof card.category === 'string'
    && (card.rarity == null || typeof card.rarity === 'string')
    && (card.secondary_element == null || typeof card.secondary_element === 'string')
    && (card.tertiary_element == null || typeof card.tertiary_element === 'string')
    && (card.species == null || typeof card.species === 'string')
    && (card.artSeed == null || (typeof card.artSeed === 'number' && Number.isFinite(card.artSeed)));
}

function isChallenge(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const challenge = value as Record<string, unknown>;
  if (!VALID_ELEMENTS.has(String(challenge.biome))
    || !['Highest', 'Lowest', 'Range'].includes(String(challenge.rank))
    || challenge.ranked !== false || challenge.category != null) return false;
  const biomes = challenge.biomes;
  if (biomes != null && (!Array.isArray(biomes) || biomes.length < 1 || biomes.length > 2
    || !biomes.every((element) => typeof element === 'string' && VALID_ELEMENTS.has(element)))) return false;
  if (challenge.rank === 'Range') {
    const powers = challenge.powers;
    return Array.isArray(powers) && powers.length === 3
      && new Set(powers).size === 3
      && powers.every((power) => Number.isSafeInteger(power) && power >= 0 && power <= 10);
  }
  return challenge.powers == null;
}

function isPointParts(value: unknown): boolean {
  return Array.isArray(value) && value.every((part) => !!part
    && typeof part.label === 'string'
    && Number.isSafeInteger(part.points) && part.points >= 0);
}

function isArenaTurn(value: unknown, index: number): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const turn = value as Record<string, unknown>;
  return turn.turn === index + 1
    && isChallenge(turn.challenge)
    && typeof turn.playerCardId === 'string'
    && typeof turn.botCardId === 'string'
    && isPointParts(turn.playerParts)
    && isPointParts(turn.botParts)
    && typeof turn.playerPoints === 'number' && Number.isSafeInteger(turn.playerPoints) && turn.playerPoints >= 0
    && typeof turn.botPoints === 'number' && Number.isSafeInteger(turn.botPoints) && turn.botPoints >= 0
    && Array.isArray(turn.scores) && turn.scores.length === 2
    && turn.scores.every((score) => Number.isSafeInteger(score) && score >= 0);
}

function isSettlement(value: unknown): value is OfflineArenaSettlement {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const settlement = value as Partial<OfflineArenaSettlement>;
  return (settlement.outcome === 'win' || settlement.outcome === 'loss' || settlement.outcome === 'draw')
    && Number.isSafeInteger(settlement.baseCoins) && (settlement.baseCoins ?? -1) >= 0
    && Number.isSafeInteger(settlement.streak) && (settlement.streak ?? -1) >= 0
    && Number.isSafeInteger(settlement.streakBonus) && (settlement.streakBonus ?? -1) >= 0
    && [1, 2, 4].includes(settlement.scoreMultiplier ?? 0)
    && [1, 2].includes(settlement.dominatorMultiplier ?? 0)
    && [1, 2].includes(settlement.pointLeaderMultiplier ?? 0)
    && Number.isSafeInteger(settlement.pointLeaderTurns) && (settlement.pointLeaderTurns ?? -1) >= 0
    && Number.isSafeInteger(settlement.baseAccountXp) && (settlement.baseAccountXp ?? -1) >= 0
    && Number.isSafeInteger(settlement.levelUpCoins) && (settlement.levelUpCoins ?? -1) >= 0
    && Number.isSafeInteger(settlement.coins) && (settlement.coins ?? -1) >= 0
    && Number.isSafeInteger(settlement.accountXp) && (settlement.accountXp ?? -1) >= 0;
}

function isArenaGame(value: unknown): value is OfflineArenaGame {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const game = value as Partial<OfflineArenaGame>;
  return typeof game.id === 'string'
    && typeof game.deckId === 'string'
    && typeof game.deckName === 'string'
    && typeof game.botName === 'string'
    && (game.status === 'active' || game.status === 'complete')
    && Array.isArray(game.schedule) && game.schedule.length === OFFLINE_ARENA_TURNS && game.schedule.every(isChallenge)
    && Array.isArray(game.playerDeck) && game.playerDeck.length === 12
    && game.playerDeck.every(isArenaCard) && new Set(game.playerDeck.map((card) => card.id)).size === 12
    && Array.isArray(game.botDeck) && game.botDeck.length === 12
    && game.botDeck.every(isArenaCard) && new Set(game.botDeck.map((card) => card.id)).size === 12
    && Number.isSafeInteger(game.currentTurn)
    && (game.currentTurn ?? -1) >= 0 && (game.currentTurn ?? 99) <= OFFLINE_ARENA_TURNS
    && Array.isArray(game.turns) && game.turns.length === game.currentTurn
    && game.turns.every(isArenaTurn)
    && Array.isArray(game.usedPlayerCards) && game.usedPlayerCards.length === game.currentTurn
    && game.usedPlayerCards.every((id, index) => typeof id === 'string' && id === game.turns?.[index]?.playerCardId)
    && Array.isArray(game.usedBotCards) && game.usedBotCards.length === game.currentTurn
    && game.usedBotCards.every((id, index) => typeof id === 'string' && id === game.turns?.[index]?.botCardId)
    && Array.isArray(game.scores) && game.scores.length === 2
    && game.scores.every((score) => Number.isSafeInteger(score) && score >= 0)
    && (game.currentTurn === 0
      ? game.scores[0] === 0 && game.scores[1] === 0
      : game.turns[game.turns.length - 1]?.scores[0] === game.scores[0]
        && game.turns[game.turns.length - 1]?.scores[1] === game.scores[1])
    && (game.reveal == null
      ? game.status === 'active' || game.currentTurn === 0
      : isArenaTurn(game.reveal, game.currentTurn)
        && game.turns[game.currentTurn - 1]?.turn === game.reveal.turn)
    && (game.status === 'active'
      ? game.currentTurn < OFFLINE_ARENA_TURNS && game.outcome == null && game.settlement == null
      : game.currentTurn === OFFLINE_ARENA_TURNS
        && (game.outcome === 'win' || game.outcome === 'loss' || game.outcome === 'draw')
        && isSettlement(game.settlement)
        && game.settlement.outcome === game.outcome)
    && (game.rewardReceipt == null || (
      Number.isSafeInteger(game.rewardReceipt.coins) && game.rewardReceipt.coins >= 0
      && Number.isSafeInteger(game.rewardReceipt.accountXp) && game.rewardReceipt.accountXp >= 0
      && Number.isSafeInteger(game.rewardReceipt.totalXp) && game.rewardReceipt.totalXp >= 0
      && Number.isSafeInteger(game.rewardReceipt.level) && game.rewardReceipt.level >= 1
      && Number.isSafeInteger(game.rewardReceipt.balance) && game.rewardReceipt.balance >= 0
    ));
}

function rewardLabel(settlement: OfflineArenaSettlement): string {
  const extras: string[] = [];
  if (settlement.dominatorMultiplier > 1) extras.push('30+ point Dominator');
  if (settlement.pointLeaderMultiplier > 1) extras.push(`Point Leader (${settlement.pointLeaderTurns}/6 turns)`);
  if (settlement.streakBonus > 0) extras.push(`+${settlement.streakBonus} win-streak Coins`);
  if (settlement.levelUpCoins > 0) extras.push(`+${settlement.levelUpCoins} account level-up Coins`);
  return `${settlement.coins.toLocaleString()} Coins · ${settlement.accountXp.toLocaleString()} account XP${extras.length ? ` · ${extras.join(' · ')}` : ''}`;
}

function outcomeTitle(outcome: OfflineArenaOutcome | null): string {
  if (outcome === 'win') return 'Duel won';
  if (outcome === 'loss') return 'Duel lost';
  if (outcome === 'draw') return 'Duel tied';
  return 'Local duel';
}

function ArenaCardView({
  card,
  imageUrl,
  compact = false,
}: {
  card: OfflineArenaCard;
  imageUrl?: string;
  compact?: boolean;
}) {
  return (
    <div className={`offline-arena-card-art${compact ? ' is-compact' : ''}`}>
      {imageUrl ? (
        <img src={imageUrl} alt="" loading="lazy" />
      ) : (
        <ProceduralArt
          species={card.species || card.name}
          seed={card.artSeed ?? null}
          element={card.element}
          secondary={card.secondary_element ?? null}
          label={card.name}
        />
      )}
    </div>
  );
}

function partSummary(parts: OfflineArenaGame['turns'][number]['playerParts']): string {
  return parts.length
    ? parts.map((part) => `${part.label} +${part.points}`).join(' · ')
    : 'No points this turn';
}

export function OfflineArenaPanel({
  provider,
  slot,
  collectionCards,
  decks,
  imageUrls,
  loading: collectionLoading,
  onProgress,
}: Props) {
  const [savedGame, setSavedGame] = useState<OfflineArenaGame | null>(null);
  const [history, setHistory] = useState<LocalArenaHistory>(emptyHistory);
  const [selectedDeckId, setSelectedDeckId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [claimingStarter, setClaimingStarter] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  const cards = useMemo(
    () => collectionCards.map(toArenaCard).filter((card): card is OfflineArenaCard => card !== null),
    [collectionCards],
  );
  const cardById = useMemo(() => new Map(cards.map((card) => [card.id, card])), [cards]);
  const collectionById = useMemo(() => new Map(collectionCards.map((entry) => [entry.card_id, entry])), [collectionCards]);
  const ruleCards = useMemo(
    () => cards.map((card) => toRuleCard(card, collectionById.get(card.id)?.quantity ?? 0)),
    [cards, collectionById],
  );
  const validDecks = useMemo(
    () => decks.filter((deck) => validateDeck(deck.card_ids, ruleCards).valid
      && deck.card_ids.every((id) => cardById.has(id))),
    [decks, ruleCards, cardById],
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void Promise.all([
      provider.loadGameState<unknown>(slot.id, ACTIVE_MATCH_KEY),
      provider.loadGameState<unknown>(slot.id, ARENA_HISTORY_KEY),
    ]).then(([gameValue, historyValue]) => {
      if (!active) return;
      if (gameValue !== null && !isArenaGame(gameValue)) {
        throw new Error('The saved local Arena match is damaged and cannot be resumed safely.');
      }
      if (historyValue !== null && !isHistory(historyValue)) {
        throw new Error('The saved local Arena results are damaged.');
      }
      setSavedGame(gameValue as OfflineArenaGame | null);
      setHistory(historyValue as LocalArenaHistory | null ?? emptyHistory);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Local Arena data could not be loaded.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [provider, slot.id]);

  useEffect(() => {
    if (!validDecks.some((deck) => deck.deck_id === selectedDeckId)) {
      setSelectedDeckId(validDecks[0]?.deck_id ?? '');
    }
  }, [validDecks, selectedDeckId]);

  const currentGame = savedGame;
  const currentTurn = currentGame?.reveal?.turn ?? (currentGame ? currentGame.currentTurn + 1 : 1);
  const challenge = currentGame
    ? currentGame.reveal?.challenge ?? currentGame.schedule[currentGame.currentTurn]
    : undefined;
  const hand = useMemo(() => {
    if (!currentGame || currentGame.status !== 'active' || currentGame.reveal) return [];
    const drawCount = Math.min(currentGame.playerDeck.length, OFFLINE_ARENA_OPENING_HAND + currentGame.currentTurn);
    const used = new Set(currentGame.usedPlayerCards);
    return currentGame.playerDeck.slice(0, drawCount).filter((card) => !used.has(card.id));
  }, [currentGame]);

  const saveMatch = async (game: OfflineArenaGame) => {
    await provider.saveGameState(slot.id, ACTIVE_MATCH_KEY, ARENA_STATE_VERSION, game, 'automatic');
    setSavedGame(game);
  };

  const settleCompletedMatch = async (game: OfflineArenaGame) => {
    if (game.status !== 'complete' || !game.settlement) throw new Error('The completed duel has no saved reward calculation.');
    const reward = await provider.settleGameReward({
      slotId: slot.id,
      game: 'battle-arena',
      requestId: game.id,
      outcome: game.settlement.outcome,
      coins: game.settlement.coins,
      accountXp: game.settlement.accountXp,
    });
    const oldResult = history.results.find((result) => result.matchId === game.id);
    const result: LocalArenaHistoryItem = {
      matchId: game.id,
      deckName: game.deckName,
      botName: game.botName,
      outcome: game.settlement.outcome,
      scores: game.scores,
      coins: game.settlement.coins,
      accountXp: game.settlement.accountXp,
      completedAt: oldResult?.completedAt ?? new Date().toISOString(),
    };
    const nextHistory: LocalArenaHistory = oldResult
      ? history
      : {
        currentWinStreak: game.settlement.streak,
        results: [result, ...history.results].slice(0, 40),
      };
    await provider.saveGameState(slot.id, ARENA_HISTORY_KEY, ARENA_STATE_VERSION, nextHistory, 'automatic');
    const settledGame: OfflineArenaGame = {
      ...game,
      rewardReceipt: {
        coins: reward.coins,
        accountXp: reward.accountXp,
        totalXp: reward.totalXp,
        level: reward.level,
        balance: reward.balance,
      },
    };
    await provider.saveGameState(slot.id, ACTIVE_MATCH_KEY, ARENA_STATE_VERSION, settledGame, 'automatic');
    setHistory(nextHistory);
    setSavedGame(settledGame);
    onProgress();
  };

  const startDuel = async () => {
    if (inFlight.current || loading || collectionLoading) return;
    const deck = validDecks.find((item) => item.deck_id === selectedDeckId);
    if (!deck) {
      setError('Choose a saved deck that passes Arena rules before starting.');
      return;
    }
    const botIds = randomLegalDeck(ruleCards);
    if (!botIds) {
      setError('Your collection does not have enough eligible cards for a local bot deck yet.');
      return;
    }
    const playerDeck = deck.card_ids.map((id) => cardById.get(id)).filter((card): card is OfflineArenaCard => !!card);
    const botDeck = botIds.map((id) => cardById.get(id)).filter((card): card is OfflineArenaCard => !!card);
    if (playerDeck.length !== 12 || botDeck.length !== 12) {
      setError('A card in the selected deck is not available for local Arena play.');
      return;
    }
    const id = globalThis.crypto?.randomUUID?.();
    if (!id) {
      setError('This device could not create a secure local match ID.');
      return;
    }
    const botName = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)]!;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const game = createOfflineArenaGame({
        id,
        deckId: deck.deck_id,
        deckName: deck.name,
        botName,
        playerDeck,
        botDeck,
      });
      await saveMatch(game);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The local duel could not be started.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const playCard = async (cardId: string) => {
    if (!currentGame || inFlight.current || busy) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      let nextGame = advanceOfflineArenaGame(currentGame, cardId);
      if (nextGame.status === 'complete') {
        const baseSettlement = calculateOfflineArenaSettlement(nextGame, history.currentWinStreak);
        const latestSlot = (await provider.listSaveSlots(slot.profile_id)).find((item) => item.id === slot.id);
        if (!latestSlot) throw new Error('The local save slot could not be found to settle the duel.');
        const levelsGained = Math.max(
          0,
          accountLevelForXp(latestSlot.total_xp + baseSettlement.accountXp) - latestSlot.level,
        );
        nextGame = {
          ...nextGame,
          settlement: calculateOfflineArenaSettlement(
            nextGame,
            history.currentWinStreak,
            levelsGained * OFFLINE_ARENA_LEVEL_UP_COINS,
          ),
        };
      }
      await saveMatch(nextGame);
      if (nextGame.status === 'complete') await settleCompletedMatch(nextGame);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The played turn could not be saved.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const continueTurn = async () => {
    if (!currentGame || inFlight.current || !currentGame.reveal) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await saveMatch(continueOfflineArenaGame(currentGame));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The next turn could not be opened.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const retryReward = async () => {
    if (!currentGame || inFlight.current || currentGame.rewardReceipt) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await settleCompletedMatch(currentGame);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The local Arena reward could not be settled. Retry safely.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const startAnother = () => {
    if (!currentGame?.rewardReceipt) return;
    setSavedGame(null);
    setError('');
  };

  const claimStarter = async () => {
    if (inFlight.current || loading || collectionLoading) return;
    inFlight.current = true;
    setClaimingStarter(true);
    setError('');
    try {
      const deck = await provider.claimStarterArenaDeck(slot.id);
      setSelectedDeckId(deck.deck_id);
      onProgress();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The local starter deck could not be added.');
    } finally {
      inFlight.current = false;
      setClaimingStarter(false);
    }
  };

  const playerCard = currentGame?.reveal
    ? currentGame.playerDeck.find((card) => card.id === currentGame.reveal?.playerCardId)
    : null;
  const botCard = currentGame?.reveal
    ? currentGame.botDeck.find((card) => card.id === currentGame.reveal?.botCardId)
    : null;

  return (
    <section className="offline-arena" aria-labelledby="offline-arena-title">
      <div className="offline-arena-heading">
        <div>
          <p className="offline-eyebrow">Simple Mode · offline</p>
          <h2 id="offline-arena-title">Battle Arena Duel</h2>
        </div>
        <span className="offline-small-badge">Local bot</span>
      </div>
      <p className="offline-muted">
        Six turns against a local rival. Your opening hand has five cards and draws one new card each turn.
        Points come from matching elements, Mythic cards, and each turn’s Power objective.
      </p>

      {loading && <p className="offline-muted" role="status">Loading local Arena save…</p>}
      {!loading && !currentGame && (
        <div className="offline-arena-setup">
          <p className="offline-arena-streak">Local win streak: {history.currentWinStreak}</p>
          {validDecks.length ? (
            <>
              <label className="offline-arena-deck-select">
                Choose a saved deck
                <select
                  value={selectedDeckId}
                  onChange={(event) => setSelectedDeckId(event.currentTarget.value)}
                  disabled={busy}
                >
                  {validDecks.map((deck) => (
                    <option value={deck.deck_id} key={deck.deck_id}>{deck.name} · 12 cards</option>
                  ))}
                </select>
              </label>
              <div className="offline-arena-reward-note">
                Current Duel rewards: 40 Coins and 100 XP for a win, 15 Coins and 40 XP for a loss,
                or 25 Coins and 70 XP for a draw. The 30-point Dominator and four-turn Point Leader bonuses
                double rewards; win streaks add Coins. Each account level gained adds another 100 Coins.
              </div>
              <button
                type="button"
                className="offline-arena-primary"
                onClick={() => void startDuel()}
                disabled={busy || collectionLoading}
              >
                {busy ? 'Saving local match…' : 'Start a local duel'}
              </button>
            </>
          ) : (
            <div className="offline-arena-empty">
              <strong>A valid 12-card deck is needed</strong>
              <p>
                Claim the original 12-card starter lineup for this local save, then edit it or build another deck.
                This one-time local gift does not change your online account or wallet.
              </p>
              <button type="button" onClick={() => void claimStarter()} disabled={claimingStarter || collectionLoading}>
                {claimingStarter ? 'Adding starter cards…' : 'Claim free starter deck'}
              </button>
            </div>
          )}
        </div>
      )}

      {currentGame && (
        <div className="offline-arena-match">
          <div className="offline-arena-scoreboard">
            <div>
              <small>You · {currentGame.deckName}</small>
              <strong>{currentGame.scores[0]}</strong>
            </div>
            <span className="offline-arena-vs">VS</span>
            <div>
              <small>{currentGame.botName}</small>
              <strong>{currentGame.scores[1]}</strong>
            </div>
          </div>

          {challenge && (
            <div className="offline-arena-objective" aria-live="polite">
              <small>{currentGame.status === 'complete' ? 'Final turn' : `Turn ${currentTurn} of ${OFFLINE_ARENA_TURNS}`}</small>
              <strong>
                {challenge.rank === 'Range'
                  ? `Power ${challenge.powers?.join(', ') ?? '—'}`
                  : `${challenge.rank} Power`}
              </strong>
              <span>
                {challenge.biomes?.length === 2
                  ? `${challenge.biomes[0]} + ${challenge.biomes[1]}`
                  : challenge.biome}
                {challenge.biomes?.length === 2 ? ' biomes · +2 points each' : ' biome · +2 points'}
                {currentTurn === OFFLINE_ARENA_TURNS ? ' · double points' : ''}
              </span>
            </div>
          )}

          {currentGame.reveal && playerCard && botCard && (
            <div className="offline-arena-reveal" aria-live="polite">
              <div className="offline-arena-reveal-cards">
                <article>
                  <ArenaCardView card={playerCard} imageUrl={imageUrls[playerCard.id]} compact />
                  <strong>{playerCard.name}</strong>
                  <small>Power {playerCard.power} · +{currentGame.reveal.playerPoints}</small>
                  <span>{partSummary(currentGame.reveal.playerParts)}</span>
                </article>
                <article>
                  <ArenaCardView card={botCard} imageUrl={imageUrls[botCard.id]} compact />
                  <strong>{botCard.name}</strong>
                  <small>Power {botCard.power} · +{currentGame.reveal.botPoints}</small>
                  <span>{partSummary(currentGame.reveal.botParts)}</span>
                </article>
              </div>
              {currentGame.status === 'active' ? (
                <button type="button" className="offline-arena-primary" onClick={() => void continueTurn()} disabled={busy}>
                  {busy ? 'Saving…' : `Continue to turn ${currentGame.currentTurn + 1}`}
                </button>
              ) : (
                <div className="offline-arena-final-result" role="status">
                  <strong>{outcomeTitle(currentGame.outcome)}</strong>
                  {currentGame.settlement && (
                    <span>{rewardLabel(currentGame.settlement)}</span>
                  )}
                  {currentGame.rewardReceipt ? (
                    <>
                      <small>Saved balance: {currentGame.rewardReceipt.balance.toLocaleString()} Coins · Level {currentGame.rewardReceipt.level}</small>
                      <button type="button" onClick={startAnother}>Prepare another duel</button>
                    </>
                  ) : (
                    <button type="button" onClick={() => void retryReward()} disabled={busy}>
                      {busy ? 'Saving reward…' : 'Retry local reward settlement'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {currentGame.status === 'active' && !currentGame.reveal && (
            <div className="offline-arena-hand">
              <div className="offline-arena-hand-heading">
                <strong>Choose a card to play</strong>
                <span>{hand.length} available · turn {currentGame.currentTurn + 1}</span>
              </div>
              <div className="offline-arena-hand-grid">
                {hand.map((card) => (
                  <button
                    type="button"
                    className="offline-arena-hand-card"
                    key={card.id}
                    onClick={() => void playCard(card.id)}
                    disabled={busy}
                    aria-label={`Play ${card.name}, Power ${card.power}, ${card.element}`}
                  >
                    <ArenaCardView card={card} imageUrl={imageUrls[card.id]} />
                    <strong>{card.name}</strong>
                    <span>Power {card.power}</span>
                    <small>
                      {card.element}
                      {card.secondary_element ? ` · ${card.secondary_element}` : ''}
                      {card.tertiary_element ? ` · ${card.tertiary_element}` : ''}
                    </small>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {history.results.length > 0 && (
        <details className="offline-arena-history">
          <summary>Recent local duels · {history.results.length}</summary>
          <ul>
            {history.results.slice(0, 5).map((result) => (
              <li key={result.matchId}>
                <span>
                  <strong>{outcomeTitle(result.outcome)}</strong>
                  <small>vs {result.botName} · {result.scores[0]}–{result.scores[1]} · {result.deckName}</small>
                </span>
                <small>+{result.coins} Coins · +{result.accountXp} XP</small>
              </li>
            ))}
          </ul>
        </details>
      )}

      {error && <p className="offline-error" role="alert">{error}</p>}
    </section>
  );
}
