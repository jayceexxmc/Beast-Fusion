import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Dices, Plus, Save, Search, Shuffle, Trash2, X } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { ALL_COMPLEX_ABILITIES, ALL_COMPLEX_ABILITIES_ALPHABETICAL, COMPLEX_ABILITIES, COMPLEX_ABILITIES_ALPHABETICAL, COMPLEX_DECK_RARITIES, COMPLEX_RARITIES, FAKIMAL_ABILITIES, FAKIMAL_ABILITIES_ALPHABETICAL, complexPowerPotentialLabel, type ComplexAbilityId } from '@/lib/complex-mode/rules';
import { complexAbilityMatchesQuery } from '@/lib/complex-mode/ability-search';
import { asComplexCard, complexDeckAdditionBlockReason, complexDeckIssues, filterComplexModeDecks } from '@/lib/complex-mode/decks';
import { buildSynergyComplexDeck, COMPLEX_CARD_PAGE_SIZE, complexAutoFillMode, EMPTY_COMPLEX_CARD_FILTERS, filterAndSortComplexCardPool, paginateComplexCardPool, uniqueComplexCardPool, type ComplexCardPoolFilters, type ComplexCardPoolSort } from '@/lib/complex-mode/deck-builder';
import { cardDisplayArtPath, cardElements, cardImageUrl, requireDb, type CardRecord } from '@/lib/beast-db';
import { CardArtworkMedia } from '@/components/card-artwork-media';
import { RARITY_LABEL, RaritySymbol } from '@/components/card-traits';
import { UnsavedDeckPrompt } from '@/components/unsaved-deck-prompt';
import { shouldWarnForUnsavedDeck } from '@/lib/unsaved-deck-prompt';
import './complex-mode.css';

type SavedComplexDeck = { id: string; name: string; card_ids: string[]; updated_at: string };
type AbilityPopupMode = { view: 'filter'; category: 'regular' | 'fakimal' };
const complexDeckFingerprint = (id: string, name: string, cardIds: readonly string[]) => JSON.stringify([id, name, cardIds]);

function abilityLimitLabels(ability: typeof ALL_COMPLEX_ABILITIES[number]) {
  return [
    'deckLimit' in ability ? `Deck limit: ${ability.deckLimit}` : null,
    'laneLimit' in ability ? `Lane limit: ${ability.laneLimit}` : null,
  ].filter((label): label is string => Boolean(label));
}

function cardPotentialLabel(card: CardRecord) {
  const complexCard = asComplexCard(card);
  return complexCard ? complexPowerPotentialLabel(complexCard.rarity) : 'Power unavailable';
}

function ComplexCardArtPreview({ card }: { card: CardRecord }) {
  const path = cardDisplayArtPath(card);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setUrl(null);
    setFailed(false);
    if (path) {
      void cardImageUrl(path)
        .then((next) => { if (live) setUrl(next); })
        .catch(() => { if (live) setFailed(true); });
    }
    return () => { live = false; };
  }, [path]);

  return <div className="complex-card-thumbnail" role="img" aria-label={`Artwork preview for ${card.name}`}>
    {url && !failed
      ? <CardArtworkMedia src={url} path={path} alt="" loading="lazy" />
      : <span>{failed || !path ? 'Art unavailable' : 'Loading art'}</span>}
  </div>;
}

export function ComplexDecksPage({ cards, userId, loading, refresh, notify }: {
  cards: CardRecord[];
  userId: string;
  loading: boolean;
  refresh: () => void;
  notify: (text: string, tone?: 'error' | 'success') => void;
}) {
  const [location, setLocation] = useLocation();
  const [decks, setDecks] = useState<SavedComplexDeck[]>([]);
  const [activeId, setActiveId] = useState('');
  const [name, setName] = useState('Complex Deck');
  const [cardIds, setCardIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<ComplexCardPoolFilters>(EMPTY_COMPLEX_CARD_FILTERS);
  const [sort, setSort] = useState<ComplexCardPoolSort>('name');
  const [abilityPopupMode, setAbilityPopupMode] = useState<AbilityPopupMode | null>(null);
  const [abilityQuery, setAbilityQuery] = useState('');
  const abilityFilterButtonRef = useRef<HTMLButtonElement>(null);
  const abilityDialogRef = useRef<HTMLElement>(null);
  const abilityPopupWasOpen = useRef(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loadingDecks, setLoadingDecks] = useState(true);
  const [error, setError] = useState('');
  const [warningOpen, setWarningOpen] = useState(false);
  const [warningError, setWarningError] = useState('');
  const savedFingerprintRef = useRef(complexDeckFingerprint('', 'Complex Deck', []));
  const dismissedFingerprintRef = useRef<string | null>(null);
  const pendingActionRef = useRef<(() => void | Promise<void>) | null>(null);
  const draftFingerprint = useMemo(() => complexDeckFingerprint(activeId, name, cardIds), [activeId, cardIds, name]);
  const draftFingerprintRef = useRef(draftFingerprint);
  draftFingerprintRef.current = draftFingerprint;
  const previousFingerprintRef = useRef(draftFingerprint);
  useEffect(() => {
    if (previousFingerprintRef.current === draftFingerprint) return;
    previousFingerprintRef.current = draftFingerprint;
    dismissedFingerprintRef.current = null;
  }, [draftFingerprint]);
  const locationRef = useRef(location);
  locationRef.current = location;
  const dismissDeckWarning = useCallback(() => {
    dismissedFingerprintRef.current = draftFingerprintRef.current;
    pendingActionRef.current = null;
    setWarningOpen(false);
  }, []);
  const requestDraftExit = useCallback((action: () => void | Promise<void>) => {
    if (!shouldWarnForUnsavedDeck(draftFingerprintRef.current, savedFingerprintRef.current, dismissedFingerprintRef.current)) {
      void action();
      return;
    }
    pendingActionRef.current = action;
    setWarningError('');
    setWarningOpen(true);
  }, []);

  useEffect(() => {
    let live = true;
    setDecks([]);
    setActiveId('');
    setCardIds([]);
    setLoadingDecks(true);
    setError('');
    void (async () => {
      try {
        const { data, error: loadError } = await requireDb().from('bf_complex_decks')
          .select('id,name,card_ids,updated_at')
          .eq('owner_id', userId)
          .order('updated_at', { ascending: false });
        if (!live) return;
        if (loadError) throw loadError;
        const saved = filterComplexModeDecks((data ?? []) as SavedComplexDeck[]);
        setDecks(saved);
        const requestedId = new URLSearchParams(window.location.search).get('deck') ?? '';
        const selected = saved.find((deck) => deck.id === requestedId) ?? saved[0];
        if (selected) {
          savedFingerprintRef.current = complexDeckFingerprint(selected.id, selected.name, selected.card_ids);
          setActiveId(selected.id);
          setName(selected.name);
          setCardIds([...selected.card_ids]);
        } else {
          savedFingerprintRef.current = complexDeckFingerprint('', 'Complex Deck', []);
        }
      } catch (reason) {
        if (live) setError(reason instanceof Error ? reason.message : 'Could not load your Complex Mode decks.');
      } finally {
        if (live) setLoadingDecks(false);
      }
    })();
    return () => { live = false; };
  }, [userId]);

  const eligible = useMemo(() => uniqueComplexCardPool(cards)
    .filter((card) => Boolean(asComplexCard(card)))
    .sort((a, b) => a.name.localeCompare(b.name)), [cards]);
  const cardById = useMemo(() => new Map(eligible.map((card) => [card.id, card])), [eligible]);
  const counts = useMemo(() => cardIds.reduce<Record<string, number>>((result, id) => {
    result[id] = (result[id] ?? 0) + 1;
    return result;
  }, {}), [cardIds]);
  const rarityCounts = useMemo(() => {
    const result = Object.fromEntries(COMPLEX_DECK_RARITIES.map((rarity) => [rarity, 0])) as Record<string, number>;
    for (const id of cardIds) {
      const rarity = cardById.get(id)?.rarity;
      if (rarity && rarity in result) result[rarity] += 1;
    }
    return result;
  }, [cardIds, cardById]);
  const issues = useMemo(() => complexDeckIssues(cardIds, cards), [cardIds, cards]);
  const sortedPool = useMemo(
    () => filterAndSortComplexCardPool(cards, filters, sort),
    [cards, filters, sort],
  );
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return sortedPool.filter((card) => {
      if (!needle) return true;
       const ability = ALL_COMPLEX_ABILITIES.find((item) => item.id === card.complex_ability_id);
       return `${card.name} ${card.rarity} ${card.category} ${card.complex_ability_id === 'none' ? 'No ability' : card.complex_ability_id} ${ability?.name ?? ''} ${ability?.description ?? ''} ${cardElements(card).join(' ')}`
        .toLocaleLowerCase().includes(needle);
    });
  }, [sortedPool, query]);
  const pageData = useMemo(() => paginateComplexCardPool(filtered, pageIndex), [filtered, pageIndex]);
  const activeFilterCount = Object.values(filters).filter((value) => value !== 'all').length;
  const selectedAbility = filters.ability === 'fakimal'
    ? null
    : ALL_COMPLEX_ABILITIES_ALPHABETICAL.find((ability) => ability.id === filters.ability);
  useEffect(() => setPageIndex(0), [query, filters, sort]);
  useEffect(() => {
    if (!abilityPopupMode) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAbilityPopupMode(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [abilityPopupMode]);
  useEffect(() => {
    if (abilityPopupMode) {
      abilityPopupWasOpen.current = true;
      abilityDialogRef.current?.focus();
    } else if (abilityPopupWasOpen.current) {
      abilityPopupWasOpen.current = false;
      abilityFilterButtonRef.current?.focus();
    }
  }, [abilityPopupMode]);
  useEffect(() => {
    if (pageData.page !== pageIndex) setPageIndex(pageData.page);
  }, [pageData.page, pageIndex]);

  const applySelectedDeck = (deck: SavedComplexDeck) => {
    savedFingerprintRef.current = complexDeckFingerprint(deck.id, deck.name, deck.card_ids);
    setActiveId(deck.id);
    setName(deck.name);
    setCardIds([...deck.card_ids]);
    setError('');
  };
  const selectDeck = (deck: SavedComplexDeck) => requestDraftExit(() => applySelectedDeck(deck));
  const applyNewDeck = () => {
    savedFingerprintRef.current = complexDeckFingerprint('', 'Complex Deck', []);
    setActiveId('');
    setName('Complex Deck');
    setCardIds([]);
    setError('');
  };
  const newDeck = () => requestDraftExit(applyNewDeck);
  const clearAll = () => {
    if (!cardIds.length) return;
    setCardIds([]);
    setError('');
  };
  const addCard = (card: CardRecord) => {
    const blockReason = complexDeckAdditionBlockReason(cardIds, card, cards);
    if (blockReason) {
      setError(blockReason);
      return;
    }
    setCardIds((current) => [...current, card.id]);
    setError('');
  };
  const removeCard = (index: number) => setCardIds((current) => current.filter((_, position) => position !== index));
  const setFilter = <K extends keyof ComplexCardPoolFilters,>(key: K, value: ComplexCardPoolFilters[K]) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };
  const buildDeck = (mode: 'fill' | 'randomize') => {
    const result = buildSynergyComplexDeck(cards, cardIds, mode);
    if (!result.cardIds) {
      notify(result.reason, 'error');
      return;
    }
    setCardIds(result.cardIds);
    setError('');
    notify(mode === 'fill'
      ? `Added ${result.cardIds.length - cardIds.length} cards to your draft. Save the deck to keep it.`
      : 'A synergy-focused deck draft is ready. Save it to keep it.');
  };
  const autoFillDeck = () => buildDeck(complexAutoFillMode(cardIds.length));
  const renderCardPager = (position: 'top' | 'bottom') => filtered.length ? <nav className="complex-card-pager" aria-label={`Card selection pages ${position}`} data-testid={`complex-card-pager-${position}`}>
    <button type="button" className="btn secondary" onClick={() => setPageIndex(pageData.page - 1)} disabled={pageData.page === 0} data-testid={`button-complex-page-previous-${position}`}>Previous</button>
    <span aria-live="polite" data-testid={`text-complex-page-${position}`}>Page {pageData.page + 1} of {pageData.pageCount} · {pageData.start + 1}–{pageData.end} of {pageData.total} · {COMPLEX_CARD_PAGE_SIZE} per page</span>
    <button type="button" className="btn secondary" onClick={() => setPageIndex(pageData.page + 1)} disabled={pageData.page >= pageData.pageCount - 1} data-testid={`button-complex-page-next-${position}`}>Next</button>
  </nav> : null;
  const limitedAbilities = COMPLEX_ABILITIES_ALPHABETICAL.filter((ability) => 'deckLimit' in ability);
  const setAbilityFilter = (abilityId: 'all' | 'fakimal' | ComplexAbilityId | 'none') => {
    setFilters((current) => ({ ...current, ability: abilityId }));
    setAbilityQuery('');
    setAbilityPopupMode(null);
  };
  const abilityOptions = abilityPopupMode?.category === 'fakimal'
    ? FAKIMAL_ABILITIES_ALPHABETICAL
    : COMPLEX_ABILITIES_ALPHABETICAL;
  const filteredAbilityOptions = abilityOptions.filter((ability) => complexAbilityMatchesQuery(ability, abilityQuery));

  const save = async (): Promise<boolean> => {
    const currentIssues = complexDeckIssues(cardIds, cards);
    if (currentIssues.length) { setError(currentIssues[0]); return false; }
    setBusy(true);
    setError('');
    try {
      const { data, error: saveError } = await requireDb().rpc('bf_complex_deck_save', {
        p_deck_id: activeId || null,
        p_name: name.trim(),
        p_card_ids: cardIds,
      });
      if (saveError) throw saveError;
      const saved = data as SavedComplexDeck;
      setDecks((current) => [saved, ...current.filter((deck) => deck.id !== saved.id)]);
      savedFingerprintRef.current = complexDeckFingerprint(saved.id, saved.name, saved.card_ids);
      dismissedFingerprintRef.current = null;
      setActiveId(saved.id);
      setName(saved.name);
      setCardIds([...saved.card_ids]);
      refresh();
      notify('Complex Mode deck saved.', 'success');
      return true;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Could not save this deck.';
      setError(message);
      setWarningError(message);
      return false;
    } finally { setBusy(false); }
  };

  const removeDeckNow = async () => {
    if (!activeId || !window.confirm(`Delete “${name}”? This only deletes the saved deck; it does not delete any cards.`)) return;
    setBusy(true);
    setError('');
    try {
      const { data, error: deleteError } = await requireDb().rpc('bf_complex_deck_delete', { p_deck_id: activeId });
      if (deleteError) throw deleteError;
      if (data !== true) throw new Error('This deck was not found or is no longer yours.');
      setDecks((current) => current.filter((deck) => deck.id !== activeId));
      applyNewDeck();
      notify('Complex Mode deck deleted.', 'success');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete this deck.');
    } finally { setBusy(false); }
  };
  const removeDeck = () => requestDraftExit(removeDeckNow);
  const saveAndContinue = async () => {
    const didSave = await save();
    if (!didSave) return;
    setWarningOpen(false);
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    if (action) await action();
  };

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.target === '_blank') return;
      const target = new URL(anchor.href, window.location.href);
      if (target.origin !== window.location.origin) return;
      const href = target.pathname + target.search + target.hash;
      if (href === locationRef.current) return;
      if (!shouldWarnForUnsavedDeck(draftFingerprintRef.current, savedFingerprintRef.current, dismissedFingerprintRef.current)) return;
      event.preventDefault();
      event.stopPropagation();
      requestDraftExit(() => setLocation(href));
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!shouldWarnForUnsavedDeck(draftFingerprintRef.current, savedFingerprintRef.current, dismissedFingerprintRef.current)) return;
      event.preventDefault();
      event.returnValue = '';
    };
    const onPopState = (event: PopStateEvent) => {
      if (!shouldWarnForUnsavedDeck(draftFingerprintRef.current, savedFingerprintRef.current, dismissedFingerprintRef.current)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      window.history.pushState(window.history.state, '', locationRef.current);
      pendingActionRef.current = () => window.history.back();
      setWarningError('');
      setWarningOpen(true);
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('popstate', onPopState, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('popstate', onPopState, true);
    };
  }, [requestDraftExit, setLocation]);

  return <main className="page-wrap complex-decks">
    <div className="page-heading">
      <div><div className="eyebrow">Battle Arena · Complex Mode</div><h1>Build your deck</h1>
        <p className="subhead">Choose 16 eligible Animal, Fusion, and Fakimal cards. Restrictions are checked as you build, and each unique card can appear only once.</p></div>
      <div className="page-heading-actions">
        <Link className="btn" href="/complex-mode">Play Complex Mode</Link>
        <Link className="btn ghost" href="/complex-mode"><ArrowLeft size={16} />Back to Complex Mode</Link>
      </div>
    </div>
    <section className="panel complex-deck-rules" aria-labelledby="complex-deck-rules-title" data-testid="panel-complex-deck-rules">
      <div className="eyebrow">Balance limits · enforced while building and saving</div>
      <h2 id="complex-deck-rules-title">Deck limits and restrictions</h2>
      <div className="complex-deck-rules-grid">
        <p><strong>16 cards total.</strong> Use eligible owned Animals, Fusions, and Fakimals with assigned abilities. Each unique card can appear only once.</p>
        <p><strong>Rarities:</strong> {COMPLEX_RARITIES.map((rarity) => RARITY_LABEL[rarity] ?? rarity).join(', ')}. Use up to four cards in one non-Mythical rarity tier and up to three in every other tier; Mythical cards are capped at two.</p>
        <p><strong>1/1 Fakimals:</strong> They do not count toward standard rarity limits and may enter any rarity-restricted lane.</p>
        <p><strong>Special finishes:</strong> You may use one Golden and one Monochrome card. Enemy abilities cannot target or affect either card.</p>
        <p><strong>Triple-element Fusions:</strong> Maximum one per rarity tier. This is separate from the three-card rarity limit (or four in the chosen tier).</p>
        <p><strong>Ability caps:</strong> {limitedAbilities.map((ability) => `${ability.name} (${ability.deckLimit})`).join(', ')} per deck.</p>
      </div>
    </section>
    <div className="complex-deck-toolbar">
      <label className="field"><span>Saved Complex Mode decks</span>
        <select className="select" value={activeId} onChange={(event) => {
          const deck = decks.find((item) => item.id === event.target.value);
          if (deck) selectDeck(deck); else newDeck();
        }} disabled={loadingDecks || busy} data-testid="select-complex-deck">
          <option value="">New deck</option>
          {decks.map((deck) => <option key={deck.id} value={deck.id}>{deck.name} · {deck.card_ids.length}/16</option>)}
        </select>
      </label>
      <button type="button" className="btn secondary" onClick={newDeck} disabled={busy} data-testid="button-new-complex-deck"><Plus size={16} />New deck</button>
      <label className="field complex-deck-name"><span>Deck name</span><input className="input" value={name} maxLength={48} onChange={(event) => setName(event.target.value)} data-testid="input-complex-deck-name" /></label>
    </div>
    {error && <div className="notice error" role="alert" data-testid="error-complex-deck">{error}</div>}
    {loading || loadingDecks ? <div className="loading-shimmer" aria-label="Loading decks" /> : <div className="complex-deck-layout">
      <section className="panel complex-deck-slots" aria-labelledby="complex-slots-heading">
        <div className="complex-deck-section-heading"><div><div className="eyebrow">Your roster</div><h2 id="complex-slots-heading">Deck cards</h2></div><span className="complex-deck-count" data-testid="text-complex-deck-count">{cardIds.length}/16</span></div>
        <div className="complex-deck-art-preview" role="group" aria-label="Visual preview of the 16-card deck" data-testid="grid-complex-deck-art">
          {Array.from({ length: 16 }, (_, index) => {
            const card = cardById.get(cardIds[index] ?? '');
            return <div
              key={`art-${index}-${card?.id ?? 'empty'}`}
              className={`complex-deck-art-item ${card ? 'filled' : 'empty'}`}
              title={card ? `Slot ${index + 1}: ${card.name}` : `Empty slot ${index + 1}`}
              data-rarity={card?.rarity?.toLowerCase()}
              data-testid={`complex-deck-art-slot-${index}`}
            >
              {card ? <ComplexCardArtPreview card={card} /> : <span aria-hidden="true">{index + 1}</span>}
              {card && <span className="complex-deck-art-rarity"><RaritySymbol rarity={card.rarity} size={12} /></span>}
              {card && <span className="complex-deck-art-number" aria-hidden="true">{index + 1}</span>}
            </div>;
          })}
        </div>
        <div className="complex-deck-rarity-counts" aria-label="Rarity counts in this deck" data-testid="list-complex-deck-rarity-counts">
          {COMPLEX_DECK_RARITIES.map((rarity) => <div className="complex-deck-rarity-count" key={rarity} data-rarity={rarity}>
            <RaritySymbol rarity={rarity} size={17} />
            <span>{RARITY_LABEL[rarity] ?? rarity}</span>
            <b data-testid={`text-complex-rarity-count-${rarity}`}>{rarityCounts[rarity] ?? 0}</b>
          </div>)}
        </div>
        <div className="complex-deck-grid" data-testid="grid-complex-deck">
          {Array.from({ length: 16 }, (_, index) => {
            const card = cardById.get(cardIds[index] ?? '');
            return <article key={`${index}-${card?.id ?? 'empty'}`} className={`complex-deck-slot ${card ? 'filled' : ''}`} data-rarity={card?.rarity?.toLowerCase()} data-testid={`complex-deck-slot-${index}`}>
              {card ? <><div className="complex-deck-slot-top"><span className="complex-deck-slot-labels"><span className="complex-deck-slot-number" data-testid={`text-complex-deck-slot-number-${index}`}>{index + 1}</span><span>{RARITY_LABEL[card.rarity!] ?? card.rarity}</span></span><button type="button" className="complex-remove" aria-label={`Remove ${card.name} from slot ${index + 1}`} onClick={() => removeCard(index)} disabled={busy} data-testid={`button-remove-complex-card-${index}`}><Trash2 size={14} /></button></div>
                <strong>{card.name}</strong><div className="complex-deck-meta">{card.is_golden ? 'Golden finish · ' : card.is_monochrome ? 'Monochrome finish · ' : ''}{cardElements(card).join(' · ')} · {cardPotentialLabel(card)}</div>
                <div className="complex-deck-ability"><b>{card.complex_ability_id === 'none' ? 'No ability' : ALL_COMPLEX_ABILITIES.find((ability) => ability.id === card.complex_ability_id)?.name}</b><span>{card.complex_ability_id === 'none' ? 'This card has no Complex Mode ability.' : ALL_COMPLEX_ABILITIES.find((ability) => ability.id === card.complex_ability_id)?.description}</span></div></>
                : <><span className="complex-empty-number">{index + 1}</span><span>Choose a card</span></>}
            </article>;
          })}
        </div>
        {issues.length > 0 && <div className="notice" role="status" data-testid="status-complex-deck-validation">{issues.slice(0, 3).map((issue) => <p key={issue}>{issue}</p>)}</div>}
        {issues.length === 0 && <div className="notice success" role="status" data-testid="status-complex-deck-valid"><Check size={16} />Deck is ready to use.</div>}
        <div className="complex-deck-actions">
          <button type="button" className="btn" onClick={() => void save()} disabled={busy || issues.length > 0 || !name.trim()} data-testid="button-save-complex-deck">{busy ? 'Saving…' : <><Save size={16} />Save deck</>}</button>
          <button type="button" className="btn secondary" onClick={clearAll} disabled={busy || loading || cardIds.length === 0} data-testid="button-clear-all-complex-deck">Clear deck</button>
          {activeId && <button type="button" className="btn ghost" onClick={() => void removeDeck()} disabled={busy} data-testid="button-delete-complex-deck"><Trash2 size={16} />Delete deck</button>}
        </div>
      </section>
      <section className="panel complex-card-pool" aria-labelledby="complex-pool-heading">
        <div className="complex-deck-section-heading"><div><div className="eyebrow">Eligible cards</div><h2 id="complex-pool-heading">Your collection</h2></div><span className="complex-deck-count">{eligible.length}</span></div>
        <div className="complex-deck-autofill">
          <div><strong>Build a synergistic deck</strong><span>Auto-fill follows legal bot deck limits and favors ability combinations from boss archetypes. Your picks stay in place.</span></div>
          <div className="complex-deck-autofill-actions">
            <button type="button" className="btn secondary" onClick={autoFillDeck} disabled={busy || loading} data-testid="button-autofill-complex-deck"><Dices size={15} />Auto-fill</button>
            <button type="button" className="btn secondary" onClick={() => buildDeck('randomize')} disabled={busy || loading} data-testid="button-randomize-complex-deck"><Shuffle size={15} />Randomize deck</button>
          </div>
        </div>
        <label className="complex-card-search"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search cards or abilities" aria-label="Search eligible Complex Mode cards" data-testid="input-search-complex-cards" /></label>
        <div className="complex-card-filters" aria-label="Filter and sort cards">
          <label className="field"><span>Rarity</span><select className="select" value={filters.rarity} onChange={(event) => setFilter('rarity', event.target.value as typeof filters.rarity)} data-testid="select-complex-filter-rarity">
            <option value="all">Any rarity</option>
            {COMPLEX_DECK_RARITIES.map((rarity) => <option key={rarity} value={rarity}>{RARITY_LABEL[rarity] ?? rarity}</option>)}
          </select></label>
          <label className="field"><span>Card type</span><select className="select" value={filters.type} onChange={(event) => setFilter('type', event.target.value as typeof filters.type)} data-testid="select-complex-filter-type">
            <option value="all">All eligible card types</option><option value="Animal">Animals</option><option value="Fusion">Fusions</option><option value="Fakimal">Fakimals</option>
          </select></label>
          <label className="field"><span>Element</span><select className="select" value={filters.element} onChange={(event) => setFilter('element', event.target.value as typeof filters.element)} data-testid="select-complex-filter-element">
            <option value="all">Any element</option><option value="Air">Air</option><option value="Water">Water</option><option value="Earth">Earth</option>
          </select></label>
          <div className="field complex-ability-filter">
            <span id="complex-ability-filter-label">Ability</span>
            <button
              ref={abilityFilterButtonRef}
              type="button"
              className="select complex-ability-filter-trigger"
               onClick={() => {
                 const fakimalSelected = filters.ability === 'fakimal'
                   || FAKIMAL_ABILITIES.some((ability) => ability.id === filters.ability);
                 setAbilityQuery('');
                 setAbilityPopupMode({ view: 'filter', category: fakimalSelected ? 'fakimal' : 'regular' });
               }}
              aria-haspopup="dialog"
              aria-expanded={Boolean(abilityPopupMode)}
              aria-labelledby="complex-ability-filter-label complex-ability-filter-value"
              data-testid="select-complex-filter-ability"
            >
              <span id="complex-ability-filter-value">{filters.ability === 'fakimal' ? 'Fakimal abilities' : filters.ability === 'none' ? 'No ability' : selectedAbility?.name ?? 'Any ability'}</span><ChevronDown size={15} />
            </button>
          </div>
          <label className="field"><span>Sort by</span><select className="select" value={sort} onChange={(event) => setSort(event.target.value as ComplexCardPoolSort)} data-testid="select-complex-sort">
          <option value="name">Name</option><option value="rarity">Rarity · Common first</option><option value="rarity-desc">Rarity · 1/1 first</option><option value="type">Card type</option><option value="element">Element</option><option value="ability">Ability</option>
          </select></label>
        </div>
        <div className="complex-card-pool-status">
          <span>{filtered.length} cards match{activeFilterCount ? ` · ${activeFilterCount} filter${activeFilterCount === 1 ? '' : 's'} active` : ''}</span>
          {(activeFilterCount > 0 || query) && <button type="button" className="text-link" onClick={() => { setFilters(EMPTY_COMPLEX_CARD_FILTERS); setQuery(''); }} data-testid="button-clear-complex-card-filters">Clear filters</button>}
        </div>
        {renderCardPager('top')}
        <div className="complex-card-list" data-testid="list-complex-card-pool">
          {pageData.items.map((card) => {
            const ability = ALL_COMPLEX_ABILITIES.find((item) => item.id === card.complex_ability_id);
            const inDeck = counts[card.id] ?? 0;
            const blockReason = complexDeckAdditionBlockReason(cardIds, card, cards);
            const disabled = Boolean(blockReason);
            return <article className="complex-card-option" key={card.id} data-rarity={card.rarity?.toLowerCase()} data-testid={`complex-card-option-${card.id}`}>
              <div className="complex-card-option-copy"><div className="complex-card-tags"><span>{RARITY_LABEL[card.rarity!] ?? card.rarity}</span><span>{card.category}</span>{card.is_golden && <span>Golden finish</span>}{card.is_monochrome && <span>Monochrome finish</span>}<span>{cardElements(card).join(' · ')}</span></div>
                <strong>{card.name}</strong><span className="complex-card-power">{cardPotentialLabel(card)} · {inDeck ? 'In deck' : 'Available'}</span>
                <b className="complex-card-ability">{card.complex_ability_id === 'none' ? 'No ability' : ability?.name ?? 'Ability unavailable'}</b><span className="complex-card-description">{card.complex_ability_id === 'none' ? 'This card has no Complex Mode ability.' : ability?.description}</span>
                {blockReason && inDeck > 0 && <span className="complex-card-description" role="status">{blockReason}</span>}</div>
              <div className="complex-card-option-actions">
                <button type="button" className="btn secondary complex-add-button" onClick={() => addCard(card)} disabled={disabled || busy} aria-label={blockReason ? `Cannot add ${card.name}: ${blockReason}` : `Add ${card.name}`} title={blockReason ?? undefined} data-testid={`button-add-complex-card-${card.id}`}><Plus size={16} />{inDeck ? 'Added' : 'Add'}</button>
                <ComplexCardArtPreview card={card} />
              </div>
            </article>;
          })}
          {!filtered.length && <p className="row-sub">{eligible.length ? 'No cards match that search.' : 'No eligible cards found. Only owned Animal, Fusion, and Fakimal cards with a supported rarity and assigned ability can be used.'}</p>}
        </div>
        {renderCardPager('bottom')}
      </section>
    </div>}
    {abilityPopupMode && <div className="complex-ability-overlay" onClick={() => setAbilityPopupMode(null)}>
      <section
        className="complex-ability-dialog"
        ref={abilityDialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="complex-ability-dialog-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        data-testid="dialog-complex-ability-browser"
      >
        <header className="complex-ability-dialog-header">
          <h2 id="complex-ability-dialog-title">Choose an ability to filter cards</h2>
          <button type="button" className="btn secondary complex-ability-close" onClick={() => setAbilityPopupMode(null)} aria-label="Back to deck builder">
            <ArrowLeft size={15} />Back
          </button>
        </header>
        <div className="complex-ability-filter-tabs" role="tablist" aria-label="Ability category">
          <button type="button" role="tab" aria-selected={abilityPopupMode.category === 'regular'} onClick={() => { setAbilityQuery(''); setAbilityPopupMode({ view: 'filter', category: 'regular' }); }} data-testid="tab-complex-ability-regular">Regular abilities</button>
          <button type="button" role="tab" aria-selected={abilityPopupMode.category === 'fakimal'} onClick={() => { setAbilityQuery(''); setAbilityPopupMode({ view: 'filter', category: 'fakimal' }); }} data-testid="tab-complex-ability-fakimal">Fakimal abilities</button>
        </div>
        <label className="complex-card-search">
          <Search size={17} aria-hidden="true" />
          <input value={abilityQuery} onChange={(event) => setAbilityQuery(event.target.value)} placeholder="Search ability names or descriptions" aria-label="Search abilities by name or description" data-testid="input-search-complex-ability-filter" />
        </label>
        <div className="complex-ability-picker-list" role="group" aria-label="Abilities in alphabetical order" data-testid="list-complex-ability-filters">
          <button type="button" aria-pressed={filters.ability === 'all'} className="complex-ability-select-card complex-ability-any-choice" onClick={() => setAbilityFilter('all')} data-testid="option-complex-ability-all">
            <span className="complex-ability-select-heading"><strong>Any ability</strong>{filters.ability === 'all' && <Check size={18} aria-hidden="true" />}</span>
            <span className="complex-ability-select-description">Show cards with any ability.</span>
          </button>
          <button type="button" aria-pressed={filters.ability === 'none'} className="complex-ability-select-card complex-ability-any-choice" onClick={() => setAbilityFilter('none')} data-testid="option-complex-ability-none">
            <span className="complex-ability-select-heading"><strong>No ability</strong>{filters.ability === 'none' && <Check size={18} aria-hidden="true" />}</span>
            <span className="complex-ability-select-description">Show cards that have no Complex Mode ability.</span>
          </button>
          {abilityPopupMode.category === 'fakimal' && <button type="button" aria-pressed={filters.ability === 'fakimal'} className="complex-ability-select-card complex-ability-any-choice" onClick={() => setAbilityFilter('fakimal')} data-testid="option-complex-ability-fakimal-all">
            <span className="complex-ability-select-heading"><strong>Any Fakimal ability</strong>{filters.ability === 'fakimal' && <Check size={18} aria-hidden="true" />}</span>
            <span className="complex-ability-select-description">Show cards with any Fakimal-only ability.</span>
          </button>}
          {filteredAbilityOptions.map((ability) => <button
            type="button"
            aria-pressed={filters.ability === ability.id}
            className="complex-ability-select-card"
            onClick={() => setAbilityFilter(ability.id)}
            key={ability.id}
            data-testid={`option-complex-ability-${ability.id}`}
          >
            <span className="complex-ability-select-heading"><strong>{ability.name}</strong>{filters.ability === ability.id && <Check size={18} aria-hidden="true" />}</span>
            <span className="complex-ability-select-description">{ability.description}</span>
            {abilityLimitLabels(ability).length > 0 && <span className="complex-ability-limits">
              {abilityLimitLabels(ability).map((label) => <span key={label}>{label}</span>)}
            </span>}
          </button>)}
          {!filteredAbilityOptions.length && <p className="row-sub" role="status">No abilities match that search.</p>}
        </div>
      </section>
    </div>}
    <UnsavedDeckPrompt
      open={warningOpen}
      busy={busy}
      canSave={issues.length === 0 && Boolean(name.trim())}
      error={warningError}
      onSave={() => void saveAndContinue()}
      onDismiss={dismissDeckWarning}
    />
  </main>;
}
