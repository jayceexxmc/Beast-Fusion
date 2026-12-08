import { useMemo, useState } from 'react';
import type {
  OfflineCollectionCard,
  OfflineDataProvider,
  OfflineDeck,
  OfflineSaveSlot,
} from './lib/data-providers/contracts';
import {
  addBlockReason,
  autofillLegalDeck,
  DECK_SIZE,
  insufficientDiversityMessage,
  MAX_PER_POWER,
  MAX_TRIPLES,
  randomLegalDeck,
  validateDeck,
  type RuleCard,
} from './lib/deck-rules';

type Props = {
  provider: OfflineDataProvider;
  slot: OfflineSaveSlot;
  collectionCards: OfflineCollectionCard[];
  decks: OfflineDeck[];
  loading: boolean;
  onChanged: () => void;
};

type DeckDraft = {
  deckId: string | null;
  originalName: string;
  originalCardIds: string[];
};

const ARENA_ELEMENTS = new Set(['Air', 'Water', 'Earth']);

function recordText(card: Record<string, unknown>, key: string, fallback = ''): string {
  return typeof card[key] === 'string' ? String(card[key]) : fallback;
}

function ruleCard(entry: OfflineCollectionCard): RuleCard | null {
  const power = Number(entry.card.power);
  if (!Number.isSafeInteger(power) || power < 0 || power > 10
    || !ARENA_ELEMENTS.has(recordText(entry.card, 'element'))) return null;
  return {
    id: entry.card_id,
    name: recordText(entry.card, 'shared_name') || recordText(entry.card, 'name', 'Card'),
    power,
    copies: entry.quantity,
    rarity: recordText(entry.card, 'rarity') || null,
    tertiary_element: recordText(entry.card, 'tertiary_element') || null,
  };
}

function sameIds(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export function OfflineDeckEditor({
  provider,
  slot,
  collectionCards,
  decks,
  loading,
  onChanged,
}: Props) {
  const [draft, setDraft] = useState<DeckDraft | null>(null);
  const [name, setName] = useState('');
  const [cardIds, setCardIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const cards = useMemo(
    () => collectionCards.map(ruleCard).filter((card): card is RuleCard => card !== null),
    [collectionCards],
  );
  const cardById = useMemo(() => new Map(cards.map((card) => [card.id, card])), [cards]);
  const currentCheck = useMemo(() => validateDeck(cardIds, cards), [cardIds, cards]);
  const diversityMessage = useMemo(() => insufficientDiversityMessage(cards), [cards]);
  const dirty = draft !== null
    && (name !== draft.originalName || !sameIds(cardIds, draft.originalCardIds));
  const normalizedQuery = query.trim().toLowerCase();
  const filteredCards = useMemo(() => {
    const matching = normalizedQuery
      ? cards.filter((card) => card.name?.toLowerCase().includes(normalizedQuery))
      : cards;
    return [...matching]
      .sort((left, right) => (left.name ?? '').localeCompare(right.name ?? ''))
      .slice(0, 60);
  }, [cards, normalizedQuery]);
  const visibleCandidates = filteredCards;
  const cardCountById = useMemo(
    () => collectionCards.reduce((map, entry) => map.set(entry.card_id, entry.quantity), new Map<string, number>()),
    [collectionCards],
  );
  const powerCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const id of cardIds) {
      const card = cardById.get(id);
      if (card) counts.set(card.power, (counts.get(card.power) ?? 0) + 1);
    }
    return counts;
  }, [cardById, cardIds]);

  const openNewDeck = () => {
    setDraft({ deckId: null, originalName: '', originalCardIds: [] });
    setName('');
    setCardIds([]);
    setQuery('');
    setError('');
  };

  const openSavedDeck = (deck: OfflineDeck) => {
    setDraft({
      deckId: deck.deck_id,
      originalName: deck.name,
      originalCardIds: [...deck.card_ids],
    });
    setName(deck.name);
    setCardIds([...deck.card_ids]);
    setQuery('');
    setError('');
  };

  const closeEditor = () => {
    if (dirty && !window.confirm('Discard the unsaved deck changes?')) return;
    setDraft(null);
    setError('');
  };

  const removeSlot = (index: number) => {
    setCardIds((current) => current.filter((_, currentIndex) => currentIndex !== index));
    setError('');
  };

  const addCard = (card: RuleCard) => {
    const reason = addBlockReason(card, cardIds, cards);
    if (reason) {
      setError(reason);
      return;
    }
    setCardIds((current) => [...current, card.id]);
    setError('');
  };

  const autoFill = () => {
    const completed = autofillLegalDeck(cards, cardIds);
    if (!completed) {
      setError(diversityMessage || 'Remove invalid cards or adjust the deck before auto-filling.');
      return;
    }
    setCardIds(completed);
    setError('');
  };

  const randomize = () => {
    const randomized = randomLegalDeck(cards);
    if (!randomized) {
      setError(diversityMessage || 'No legal 12-card deck can be built from this collection.');
      return;
    }
    setCardIds(randomized);
    setError('');
  };

  const save = async () => {
    if (!draft || !currentCheck.valid || !name.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      await provider.saveDeck({
        slotId: slot.id,
        deckId: draft.deckId,
        name: name.trim(),
        cardIds,
      });
      setDraft(null);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The deck could not be saved to this device.');
    } finally {
      setSaving(false);
    }
  };

  const deleteDeck = async (deck: OfflineDeck) => {
    if (deletingId || !window.confirm(`Delete “${deck.name}” from this save? Your cards will remain in your collection.`)) return;
    setDeletingId(deck.deck_id);
    setError('');
    try {
      await provider.deleteDeck(slot.id, deck.deck_id);
      if (draft?.deckId === deck.deck_id) setDraft(null);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The saved deck could not be deleted.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="offline-deck-editor" aria-labelledby="offline-deck-title">
      <div className="offline-deck-heading">
        <div>
          <p className="offline-eyebrow">Local Battle Arena setup</p>
          <h3 id="offline-deck-title">Saved decks · {decks.length}</h3>
        </div>
        <button type="button" className="offline-deck-new" onClick={openNewDeck} disabled={loading || saving}>
          Build a deck
        </button>
      </div>
      <p className="offline-muted">
        Decks save only to this device. A valid Arena deck uses 12 distinct cards, no more than two cards at each Power,
        and no more than four triple-element cards or one per rarity.
      </p>

      {loading && <p className="offline-muted" role="status">Loading local decks…</p>}
      {!loading && decks.length === 0 && <p className="offline-muted">No saved decks yet. Build one from your collection.</p>}
      {decks.length > 0 && (
        <ul className="offline-deck-saved-list">
          {decks.map((deck) => {
            const validation = validateDeck(deck.card_ids, cards);
            return (
              <li key={deck.deck_id}>
                <div>
                  <strong>{deck.name}</strong>
                  <small>{deck.card_ids.length}/{DECK_SIZE} cards · {validation.valid ? 'Ready' : 'Needs repair'}</small>
                  {!validation.valid && (
                    <small className="offline-deck-issue">{validation.issues[0]}</small>
                  )}
                </div>
                <div className="offline-deck-row-actions">
                  <button type="button" onClick={() => openSavedDeck(deck)} disabled={saving}>Edit</button>
                  <button
                    type="button"
                    className="is-danger"
                    onClick={() => void deleteDeck(deck)}
                    disabled={deletingId !== null}
                  >
                    {deletingId === deck.deck_id ? 'Deleting…' : 'Delete'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {draft && (
        <div className="offline-deck-draft" aria-label={draft.deckId ? 'Edit local deck' : 'Build a local deck'}>
          <div className="offline-deck-draft-heading">
            <strong>{draft.deckId ? 'Edit deck' : 'New deck'}</strong>
            <button type="button" onClick={closeEditor} disabled={saving}>Close</button>
          </div>
          <label className="offline-deck-name">
            Deck name
            <input
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              maxLength={40}
              placeholder="Example: Air roster"
              autoComplete="off"
            />
          </label>

          <div className="offline-deck-progress">
            <strong>{cardIds.length}/{DECK_SIZE}</strong>
            <span>{currentCheck.valid ? 'Ready for the arena' : 'Complete and repair the deck to save'}</span>
            <span>Triples {currentCheck.triples}/{MAX_TRIPLES}</span>
          </div>
          <div className="offline-deck-powers" aria-label="Power counts">
            {Array.from({ length: 11 }, (_, power) => (
              <span key={power} className={(powerCounts.get(power) ?? 0) >= MAX_PER_POWER ? 'is-full' : ''}>
                P{power} {powerCounts.get(power) ?? 0}/{MAX_PER_POWER}
              </span>
            ))}
          </div>

          <div className="offline-deck-current">
            {Array.from({ length: DECK_SIZE }, (_, index) => {
              const id = cardIds[index];
              const card = id ? cardById.get(id) : undefined;
              return (
                <div className={`offline-deck-slot ${id && !card ? 'is-missing' : ''}`} key={`${index}-${id ?? 'empty'}`}>
                  <span>
                    <small>Slot {index + 1}</small>
                    <strong>{id ? card?.name ?? 'Unavailable card' : 'Empty'}</strong>
                    {card && <small>Power {card.power}{card.tertiary_element ? ' · Triple' : ''}</small>}
                  </span>
                  {id && (
                    <button type="button" aria-label={`Remove ${card?.name ?? 'unavailable card'} from slot ${index + 1}`} onClick={() => removeSlot(index)}>
                      Remove
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {currentCheck.issues.length > 0 && (
            <ul className="offline-deck-validation" aria-label="Deck validation">
              {currentCheck.issues.map((issue) => <li key={issue}>{issue}</li>)}
            </ul>
          )}

          <div className="offline-deck-actions">
            <button type="button" onClick={autoFill} disabled={cardIds.length >= DECK_SIZE || !!diversityMessage}>
              Auto-fill
            </button>
            <button type="button" onClick={randomize} disabled={!!diversityMessage}>
              Randomize
            </button>
            <button type="button" className="is-primary" onClick={() => void save()} disabled={!currentCheck.valid || !name.trim() || saving}>
              {saving ? 'Saving…' : 'Save deck'}
            </button>
          </div>

          <label className="offline-deck-search">
            Find a card
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              placeholder="Search names to narrow the list"
            />
          </label>
          {visibleCandidates.length === 0 ? (
            <p className="offline-muted">No cards match that search.</p>
          ) : (
            <div className="offline-deck-card-list" aria-label="Available cards">
              {visibleCandidates.map((card) => {
                const reason = addBlockReason(card, cardIds, cards);
                const quantity = cardCountById.get(card.id) ?? card.copies;
                return (
                  <div className="offline-deck-card-choice" key={card.id}>
                    <span>
                      <strong>{card.name}</strong>
                      <small>
                        Power {card.power} · {card.rarity || 'Common'} · {quantity} owned
                        {card.tertiary_element ? ' · Triple element' : ''}
                      </small>
                    </span>
                    <button
                      type="button"
                      onClick={() => addCard(card)}
                      disabled={!!reason || saving}
                      title={reason || undefined}
                    >
                      Add
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {cards.length > visibleCandidates.length && (
            <p className="offline-muted">
              {normalizedQuery
                ? `Showing the first ${visibleCandidates.length} matching cards. Narrow the search for more precise results.`
                : `Showing ${visibleCandidates.length} cards. Search by name to find others in your collection.`}
            </p>
          )}
        </div>
      )}

      {error && <p className="offline-error" role="alert">{error}</p>}
    </section>
  );
}
