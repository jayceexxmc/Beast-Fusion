import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BadgeCheck, Sparkles } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './components/ui/dialog';
import { OfflineBfaGradeSeal } from './components/offline-bfa-grade-seal';
import type { BfaGradeCardSnapshot } from './components/bfa-grade-seal';
import type {
  OfflineCardGradeReceipt,
  OfflineCollectionCard,
  OfflineDataProvider,
  OfflineGradedCardCopy,
  OfflineSaveSlot,
} from './lib/data-providers/contracts';
import './components/card-grading-panel.css';
import './offline-card-grading.css';

type Props = {
  provider: OfflineDataProvider;
  slot: OfflineSaveSlot;
  cards: OfflineCollectionCard[];
  coinBalance: number;
  revision: number;
  onProgress: () => void;
};

type SortOption = 'name' | 'newest' | 'power' | 'rarity';
type GradedSortOption = 'grade' | 'graded-newest' | SortOption;

const GRADE_COST = 1_000;
const EXPEDITE_COST = 1_000;
const PAGE_SIZE = 20;
const RARITY_ORDER: Record<string, number> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
  mythical: 5,
};

function text(card: Record<string, unknown>, key: string): string {
  return typeof card[key] === 'string' ? card[key] as string : '';
}

function number(card: Record<string, unknown>, key: string, fallback = 0): number {
  const value = card[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function cardName(entry: OfflineCollectionCard): string {
  return text(entry.card, 'shared_name') || text(entry.card, 'name') || 'Unnamed card';
}

function cardRarity(entry: OfflineCollectionCard): string {
  return text(entry.card, 'rarity') || 'Common';
}

function cardFinish(entry: OfflineCollectionCard): string {
  const finishes = [
    entry.card.is_golden === true ? 'Golden' : '',
    entry.card.is_monochrome === true ? 'Monochrome' : '',
  ].filter(Boolean);
  return finishes.length ? finishes.join(' · ') : 'Standard';
}

function cardSnapshot(entry: OfflineCollectionCard): BfaGradeCardSnapshot {
  return {
    id: entry.card_id,
    name: cardName(entry),
    species: text(entry.card, 'species') || null,
    art_seed: typeof entry.card.art_seed === 'number' ? entry.card.art_seed : null,
    element: text(entry.card, 'element') || null,
    secondary_element: text(entry.card, 'secondary_element') || null,
    crop_x: number(entry.card, 'crop_x', 50),
    crop_y: number(entry.card, 'crop_y', 50),
    image_path: text(entry.card, 'image_path') || null,
    shared_image_path: text(entry.card, 'shared_image_path') || null,
    discovery_private_image_path: text(entry.card, 'discovery_private_image_path') || null,
    variant_id: text(entry.card, 'variant_id') || null,
    standalone_variant_id: text(entry.card, 'standalone_variant_id') || null,
    category: text(entry.card, 'category') || null,
    is_golden: entry.card.is_golden === true,
    is_monochrome: entry.card.is_monochrome === true,
  };
}

function isLocalAssetPath(path: string): boolean {
  return path.startsWith('offline-assets/')
    && path.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..');
}

async function resolveLocalImage(card: OfflineCollectionCard): Promise<string | null> {
  const path = text(card.card, 'shared_image_path') || text(card.card, 'image_path')
    || text(card.card, 'discovery_private_image_path');
  if (!isLocalAssetPath(path)) return null;
  const file = await Filesystem.getUri({ path, directory: Directory.Data });
  return Capacitor.convertFileSrc(file.uri);
}

function formatDue(value: string | null): string {
  if (!value) return 'Result ready';
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return 'Result time unavailable';
  const remaining = time - Date.now();
  if (remaining <= 0) return 'Result ready';
  const hours = Math.floor(remaining / 3_600_000);
  const minutes = Math.ceil((remaining % 3_600_000) / 60_000);
  return hours > 0 ? `Ready in ${hours}h ${minutes}m` : `Ready in ${minutes}m`;
}

function useLocalCardImages(cards: OfflineCollectionCard[]) {
  const [images, setImages] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    void Promise.all(cards.map(async (card) => {
      try {
        const source = await resolveLocalImage(card);
        return source ? { cardId: card.card_id, source } : null;
      } catch {
        return null;
      }
    })).then((results) => {
      if (!live) return;
      setImages((current) => ({
        ...current,
        ...Object.fromEntries(
          results.filter((result): result is { cardId: string; source: string } => result !== null)
            .map(({ cardId, source }) => [cardId, source]),
        ),
      }));
    });
    return () => { live = false; };
  }, [cards]);
  return images;
}

function GradedCopyPreview({
  card,
  copy,
  imageUrl,
}: {
  card: OfflineCollectionCard;
  copy: OfflineGradedCardCopy;
  imageUrl?: string;
}) {
  const snapshot = cardSnapshot(card);
  if (copy.grade == null) {
    return (
      <div className="offline-grade-pending-art" role="img" aria-label={`BFA grade pending for ${cardName(card)}`}>
        <BadgeCheck size={24} />
        <span>{formatDue(copy.result_due_at)}</span>
      </div>
    );
  }
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="card-grading-copy-preview-trigger"
          aria-label={`Enlarge ${cardName(card)}, BFA grade ${copy.grade} out of 10`}
          title="Tap to enlarge"
        >
          <OfflineBfaGradeSeal card={snapshot} grade={copy.grade} imageUrl={imageUrl ?? null} />
          <span className="card-grading-copy-preview-hint">Tap to enlarge</span>
        </button>
      </DialogTrigger>
      <DialogContent className="card-grading-copy-preview-dialog">
        <DialogHeader className="card-grading-copy-preview-header">
          <DialogTitle>{cardName(card)}</DialogTitle>
          <DialogDescription>
            BFA grade {copy.grade}/10 · {text(card.card, 'element') || 'No element'}
            {text(card.card, 'secondary_element') ? ` + ${text(card.card, 'secondary_element')}` : ''}.
          </DialogDescription>
        </DialogHeader>
        <div className="card-grading-copy-preview-large">
          <OfflineBfaGradeSeal card={snapshot} grade={copy.grade} imageUrl={imageUrl ?? null} large />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function OfflineCardGradingPanel({
  provider,
  slot,
  cards,
  coinBalance,
  revision,
  onProgress,
}: Props) {
  const [copies, setCopies] = useState<OfflineGradedCardCopy[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [gradedSearch, setGradedSearch] = useState('');
  const [cardId, setCardId] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('name');
  const [gradedSort, setGradedSort] = useState<GradedSortOption>('grade');
  const [page, setPage] = useState(0);
  const [expedite, setExpedite] = useState(false);
  const requestRef = useRef<{ action: string; id: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await provider.listGradedCardCopies(slot.id);
      setCopies(next);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Local grading records could not be loaded.');
    } finally {
      setLoaded(true);
    }
  }, [provider, slot.id]);

  useEffect(() => { void refresh(); }, [refresh, revision]);
  const hasPending = copies.some((copy) => copy.status === 'pending');
  useEffect(() => {
    if (!hasPending) return;
    const timer = window.setInterval(() => { void refresh(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [hasPending, refresh]);

  const copiesByCard = useMemo(() => {
    const map = new Map<string, OfflineGradedCardCopy[]>();
    for (const copy of copies) map.set(copy.card_id, [...(map.get(copy.card_id) ?? []), copy]);
    return map;
  }, [copies]);
  const rarityOrder = useMemo(() => RARITY_ORDER, []);
  const available = useMemo(() => cards.filter((card) => {
    const savedCopies = copiesByCard.get(card.card_id) ?? [];
    const ungraded = Math.max(0, card.quantity - savedCopies.length);
    const canRegrade = savedCopies.some((copy) => copy.status === 'graded' && copy.regrade_count < 1);
    return ungraded > 0 || canRegrade || savedCopies.some((copy) => copy.status === 'pending');
  }).sort((a, b) => {
    const byName = cardName(a).localeCompare(cardName(b)) || a.card_id.localeCompare(b.card_id);
    if (sortBy === 'newest') return (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0) || byName;
    if (sortBy === 'power') return number(b.card, 'power') - number(a.card, 'power') || byName;
    if (sortBy === 'rarity') {
      const aRarity = rarityOrder[cardRarity(a).toLowerCase()] ?? -1;
      const bRarity = rarityOrder[cardRarity(b).toLowerCase()] ?? -1;
      return bRarity - aRarity || byName;
    }
    return byName;
  }), [cards, copiesByCard, rarityOrder, sortBy]);
  const filteredAvailable = useMemo(() => available.filter((card) =>
    `${cardName(card)} ${cardRarity(card)}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  ), [available, search]);
  const selectedCard = filteredAvailable.find((card) => card.card_id === cardId) ?? filteredAvailable[0];
  const selectedCopies = selectedCard ? copiesByCard.get(selectedCard.card_id) ?? [] : [];
  const ungradedCopies = selectedCard ? Math.max(0, selectedCard.quantity - selectedCopies.length) : 0;
  const gradedCards = useMemo(() => cards
    .filter((card) => (copiesByCard.get(card.card_id)?.length ?? 0) > 0)
    .filter((card) => `${cardName(card)} ${cardRarity(card)} ${text(card.card, 'category')}`
      .toLocaleLowerCase().includes(gradedSearch.trim().toLocaleLowerCase()))
    .sort((a, b) => {
      const byName = cardName(a).localeCompare(cardName(b)) || a.card_id.localeCompare(b.card_id);
      const rowsA = copiesByCard.get(a.card_id) ?? [];
      const rowsB = copiesByCard.get(b.card_id) ?? [];
      if (gradedSort === 'grade') {
        const highest = (rows: OfflineGradedCardCopy[]) => Math.max(0, ...rows.map((copy) => copy.grade ?? 0));
        return highest(rowsB) - highest(rowsA) || byName;
      }
      if (gradedSort === 'graded-newest') {
        const newest = (rows: OfflineGradedCardCopy[]) => Math.max(0, ...rows.map((copy) => Date.parse(copy.updated_at) || 0));
        return newest(rowsB) - newest(rowsA) || byName;
      }
      if (gradedSort === 'newest') return (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0) || byName;
      if (gradedSort === 'power') return number(b.card, 'power') - number(a.card, 'power') || byName;
      if (gradedSort === 'rarity') {
        const aRarity = rarityOrder[cardRarity(a).toLowerCase()] ?? -1;
        const bRarity = rarityOrder[cardRarity(b).toLowerCase()] ?? -1;
        return bRarity - aRarity || byName;
      }
      return byName;
    }), [cards, copiesByCard, gradedSearch, gradedSort, rarityOrder]);
  const pageCount = Math.max(1, Math.ceil(gradedCards.length / PAGE_SIZE));
  const visiblePage = Math.min(page, pageCount - 1);
  const visibleCards = useMemo(
    () => gradedCards.slice(visiblePage * PAGE_SIZE, (visiblePage + 1) * PAGE_SIZE),
    [gradedCards, visiblePage],
  );
  const imageCards = useMemo(() => {
    const byId = new Map(visibleCards.map((card) => [card.card_id, card]));
    if (selectedCard) byId.set(selectedCard.card_id, selectedCard);
    return [...byId.values()];
  }, [selectedCard, visibleCards]);
  const images = useLocalCardImages(imageCards);
  const price = GRADE_COST + (expedite ? EXPEDITE_COST : 0);

  const submit = async (regradeCopyId: string | null = null) => {
    if (!selectedCard || busy) return;
    if (regradeCopyId) {
      const confirmed = window.confirm(
        `Use this copy’s only regrade attempt for ${price.toLocaleString()} coins? ${expedite ? 'The result is immediate.' : 'The current grade stays visible for 24 hours.'}`,
      );
      if (!confirmed) return;
    }
    const action = `${selectedCard.card_id}:${regradeCopyId ?? 'new'}:${expedite ? 'instant' : 'standard'}`;
    let requestId = requestRef.current?.action === action ? requestRef.current.id : null;
    requestId ??= crypto.randomUUID();
    requestRef.current = { action, id: requestId };
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const receipt: OfflineCardGradeReceipt = await provider.submitCardGrade({
        slotId: slot.id,
        cardId: selectedCard.card_id,
        requestId,
        regradeCopyId,
        expedite,
      });
      requestRef.current = null;
      const due = receipt.copy.result_due_at
        ? new Date(receipt.copy.result_due_at).toLocaleString()
        : '';
      setMessage(receipt.copy.status === 'graded'
        ? `${cardName(selectedCard)} received grade ${receipt.copy.grade}/10. ${receipt.coinsSpent.toLocaleString()} coins spent.`
        : `Grading started. ${receipt.copy.pending_regrade && receipt.copy.grade !== null
          ? `The current grade ${receipt.copy.grade}/10 stays visible until the new result is ready.`
          : ''} Expected by ${due}. ${receipt.coinsSpent.toLocaleString()} coins spent.`);
      await refresh();
      onProgress();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The card could not be sent for grading.');
    } finally {
      setBusy(false);
    }
  };

  const visibleArt = selectedCard ? images[selectedCard.card_id] : undefined;

  return (
    <section className="card-grading-hub offline-card-grading-hub" aria-labelledby="offline-grading-title">
      <div className="card-grading-hub-intro">
        <span className="eyebrow">Local grading</span>
        <h2 id="offline-grading-title">BFA card grading</h2>
        <p>
          Grade a physical copy locally. Standard grading costs 1,000 coins and takes 24 hours;
          immediate grading costs 2,000. Each completed copy can use one regrade.
        </p>
      </div>
      {error && <p className="offline-error" role="alert">{error}</p>}
      {message && <p className="offline-success" role="status">{message}</p>}
      {!loaded ? (
        <p className="offline-muted" role="status">Loading local grading records…</p>
      ) : available.length === 0 ? (
        <p className="card-grading-empty">
          {cards.length
            ? 'Every card copy has been graded and its one-time regrade has been used.'
            : 'Add cards to your local collection before sending one for grading.'}
        </p>
      ) : (
        <>
          <div className="card-grading-picker">
            <strong className="card-grading-picker-title">Choose a card</strong>
            <div className="card-grading-picker-tools">
              <label>
                <span>Search</span>
                <input
                  className="input"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search your collection"
                  aria-label="Search cards to grade"
                />
              </label>
              <label>
                <span>Sort by</span>
                <select className="select" value={sortBy} onChange={(event) => setSortBy(event.target.value as SortOption)}>
                  <option value="name">Name (A–Z)</option>
                  <option value="newest">Recently added</option>
                  <option value="power">Power (high to low)</option>
                  <option value="rarity">Rarity (high to low)</option>
                </select>
              </label>
            </div>
            {filteredAvailable.length ? (
              <select
                className="select card-grading-card-select"
                value={selectedCard?.card_id ?? ''}
                onChange={(event) => setCardId(event.target.value)}
                aria-label="Choose a card to grade"
              >
                {filteredAvailable.map((card) => {
                  const saved = copiesByCard.get(card.card_id) ?? [];
                  const ungraded = Math.max(0, card.quantity - saved.length);
                  return (
                    <option key={card.card_id} value={card.card_id}>
                      {cardName(card)} · {cardRarity(card)} · {ungraded} ungraded
                      {saved.some((copy) => copy.status === 'graded' && copy.regrade_count < 1)
                        ? ' · regrade available'
                        : ''}
                    </option>
                  );
                })}
              </select>
            ) : (
              <p className="card-grading-empty">No gradeable cards match that search.</p>
            )}
          </div>
          {selectedCard && (
            <section className="card-grading-panel" aria-label={`BFA grading for ${cardName(selectedCard)}`}>
              <div className="card-grading-preview">
                <div className="card-grading-preview-art offline-grade-card-art">
                  {visibleArt ? <img src={visibleArt} alt="" /> : <span>{cardRarity(selectedCard)}</span>}
                </div>
                <div className="card-grading-preview-copy">
                  <span>Selected card</span>
                  <strong>{cardName(selectedCard)}</strong>
                  <small>{cardRarity(selectedCard)} · Power {number(selectedCard.card, 'power')} · {cardFinish(selectedCard)}</small>
                  <small>{ungradedCopies} ungraded {ungradedCopies === 1 ? 'copy' : 'copies'} · {coinBalance.toLocaleString()} coins</small>
                </div>
              </div>
              <label className="card-grading-expedite">
                <input
                  type="checkbox"
                  checked={expedite}
                  onChange={(event) => setExpedite(event.target.checked)}
                  disabled={busy}
                />
                <span>
                  <strong>Get the result immediately</strong>
                  <small>Pay 1,000 extra coins to skip the 24-hour wait.</small>
                </span>
              </label>
              {selectedCopies.length > 0 && (
                <div className="card-grading-results" aria-label="Existing local BFA grades">
                  {selectedCopies.map((copy) => (
                    <div className="card-grade-entry" key={copy.id}>
                      {copy.grade !== null && (
                        <OfflineBfaGradeSeal
                          card={cardSnapshot(selectedCard)}
                          grade={copy.grade}
                          imageUrl={images[selectedCard.card_id] ?? null}
                        />
                      )}
                      <div className="card-grade-copy">
                        <span className="card-grade-chip">
                          <BadgeCheck size={14} />
                          {copy.status === 'pending'
                            ? copy.pending_regrade && copy.grade !== null
                              ? `Grade ${copy.grade}/10 · regrade pending`
                              : 'Grade pending'
                            : `Grade ${copy.grade ?? '—'}/10`}
                        </span>
                        {copy.status === 'pending' && (
                          <span className="card-grading-due">{formatDue(copy.result_due_at)}</span>
                        )}
                        {copy.status === 'graded' && copy.regrade_count < 1 && (
                          <button
                            type="button"
                            className="btn secondary card-regrade-button"
                            disabled={busy || coinBalance < price}
                            onClick={() => void submit(copy.id)}
                          >
                            <Sparkles size={15} />
                            Use one-time regrade · {price.toLocaleString()} coins
                          </button>
                        )}
                        {copy.status === 'graded' && copy.regrade_count >= 1 && (
                          <span className="card-grading-due">One-time regrade used</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {ungradedCopies > 0 && (
                <div className="card-grading-footer">
                  <span>{ungradedCopies} ungraded {ungradedCopies === 1 ? 'copy' : 'copies'} available</span>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy || coinBalance < price}
                    onClick={() => void submit()}
                  >
                    <Sparkles size={16} />
                    {busy ? 'Saving locally…' : `Grade a copy · ${price.toLocaleString()} coins`}
                  </button>
                </div>
              )}
            </section>
          )}
        </>
      )}
      {gradedCards.length > 0 && (
        <section className="card-grading-graded" aria-labelledby="offline-graded-cards-title">
          <div className="card-grading-graded-heading">
            <div><span className="eyebrow">Your local collection</span><h3 id="offline-graded-cards-title">Already graded</h3></div>
            <span className="card-grading-graded-count">{copies.length} copies</span>
          </div>
          <div className="card-grading-graded-tools">
            <label>
              <span>Search graded cards</span>
              <input
                className="input"
                type="search"
                value={gradedSearch}
                onChange={(event) => { setGradedSearch(event.target.value); setPage(0); }}
                placeholder="Name, rarity, or type"
                aria-label="Search already graded cards"
              />
            </label>
            <label>
              <span>Sort graded cards</span>
              <select
                className="select"
                value={gradedSort}
                onChange={(event) => { setGradedSort(event.target.value as GradedSortOption); setPage(0); }}
              >
                <option value="grade">Highest grade</option>
                <option value="graded-newest">Recently graded</option>
                <option value="name">Name (A–Z)</option>
                <option value="newest">Recently added</option>
                <option value="power">Power (high to low)</option>
                <option value="rarity">Rarity (high to low)</option>
              </select>
            </label>
          </div>
          {visibleCards.length ? (
            <div className="card-grading-graded-grid">
              {visibleCards.map((card) => {
                const cardCopies = copiesByCard.get(card.card_id) ?? [];
                return (
                  <article className="card-grading-graded-card" key={card.card_id}>
                    <div className="card-grading-graded-copies">
                      {cardCopies.map((copy, index) => (
                        <div className="card-grading-graded-copy-item" key={copy.id}>
                          <div className="card-grading-graded-copy-art">
                            <GradedCopyPreview card={card} copy={copy} imageUrl={images[card.card_id]} />
                          </div>
                          <span className="card-grading-copy-status">
                            Copy {index + 1} · {copy.status === 'pending' && copy.grade === null
                              ? formatDue(copy.result_due_at)
                              : `Grade ${copy.grade ?? '—'}/10`}
                          </span>
                          {copy.pending_regrade && <small className="card-grading-copy-detail">One-time regrade pending</small>}
                        </div>
                      ))}
                    </div>
                    <div className="card-grading-graded-copy">
                      <strong>{cardName(card)}</strong>
                      <span>{cardRarity(card)} · {cardFinish(card)}</span>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="card-grading-empty">No graded cards match that search.</p>
          )}
          {gradedCards.length > PAGE_SIZE && (
            <nav className="card-grading-graded-pages" aria-label="Graded card pages">
              <button
                type="button"
                className="btn secondary"
                disabled={visiblePage === 0}
                onClick={() => setPage(visiblePage - 1)}
              >
                <ArrowLeft size={15} /> Previous
              </button>
              <span>Page {visiblePage + 1} of {pageCount} · {visiblePage * PAGE_SIZE + 1}–{Math.min(gradedCards.length, (visiblePage + 1) * PAGE_SIZE)} of {gradedCards.length}</span>
              <button
                type="button"
                className="btn secondary"
                disabled={visiblePage >= pageCount - 1}
                onClick={() => setPage(visiblePage + 1)}
              >
                Next <ArrowRight size={15} />
              </button>
            </nav>
          )}
        </section>
      )}
      {hasPending && (
        <p className="offline-muted" role="status" aria-live="polite">
          Pending local grades update automatically while this screen is open.
        </p>
      )}
    </section>
  );
}
