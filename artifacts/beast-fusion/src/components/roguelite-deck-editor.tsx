import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Dices, Minus, Pencil, Plus, Search, Shuffle } from 'lucide-react';
import { ALL_COMPLEX_ABILITIES, ALL_COMPLEX_ABILITIES_ALPHABETICAL, COMPLEX_ABILITIES_ALPHABETICAL, COMPLEX_DECK_RARITIES, FAKIMAL_ABILITIES, FAKIMAL_ABILITIES_ALPHABETICAL, complexPowerPotentialLabel } from '@/lib/complex-mode/rules';
import { complexAbilityMatchesQuery } from '@/lib/complex-mode/ability-search';
import { CARD_RARITIES, normalizeRarity, RARITY_LABEL, RaritySymbol } from '@/components/card-traits';
import { createRogueliteDeckDraft, rogueliteDeckAdditionBlockReason, rogueliteDeckIssues, rogueliteRarityLimit, sortRogueliteEditorCards, uniqueRogueliteSourceCards, type RogueliteEditorSortMode } from '@/lib/roguelite-deck-editor';
import { RogueCardArtPreview, type RogueliteEditorCard } from '@/components/roguelite-card-art-preview';

type Props = {
  cards: RogueliteEditorCard[];
  cardIds: string[];
  onCardIdsChange: (ids: string[]) => void;
  onSave: () => void;
  onCancel: () => void;
  onRenameDeck: () => void;
  renameDeckForm?: ReactNode;
  busy: boolean;
  battlesWon: number;
};

type Filters = { rarity: string; type: string; element: string; abilitySet: 'all' | 'regular' | 'fakimal'; ability: string };
type AbilityPickerCategory = 'regular' | 'fakimal';
const EMPTY_FILTERS: Filters = { rarity: 'all', type: 'all', element: 'all', abilitySet: 'all', ability: 'all' };

function abilityLimitLabels(ability: typeof ALL_COMPLEX_ABILITIES[number]) {
  return [
    'deckLimit' in ability ? `Deck limit: ${ability.deckLimit}` : null,
    'laneLimit' in ability ? `Lane limit: ${ability.laneLimit}` : null,
  ].filter((label): label is string => Boolean(label));
}

function rarityOf(card: RogueliteEditorCard) {
  return normalizeRarity(card.run_modifier?.rarity ?? card.rarity);
}

function abilityIdOf(card: RogueliteEditorCard) {
  return card.run_modifier?.ability_id ?? card.complex_ability_id;
}

function elementsOf(card: RogueliteEditorCard) {
  return [...new Set([...card.elements, ...(card.run_modifier?.elements ?? [])])];
}

export function RogueliteDeckEditor({ cards, cardIds, onCardIdsChange, onSave, onCancel, onRenameDeck, renameDeckForm, busy, battlesWon }: Props) {
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<RogueliteEditorSortMode>('name');
  const [pageIndex, setPageIndex] = useState(0);
  const [notice, setNotice] = useState('');
  const [abilityPickerOpen, setAbilityPickerOpen] = useState(false);
  const [abilityPickerCategory, setAbilityPickerCategory] = useState<AbilityPickerCategory>('regular');
  const [abilityQuery, setAbilityQuery] = useState('');
  const abilityFilterButtonRef = useRef<HTMLButtonElement>(null);
  const pool = useMemo(() => uniqueRogueliteSourceCards(cards, cardIds), [cards, cardIds]);
  const cardById = useMemo(() => new Map(pool.map((card) => [card.id, card])), [pool]);
  const rarityLimit = rogueliteRarityLimit(battlesWon);
  const currentDeckIssues = useMemo(
    () => rogueliteDeckIssues(cardIds, pool, battlesWon),
    [battlesWon, cardIds, pool],
  );
  const selectedCounts = useMemo(() => cardIds.reduce<Record<string, number>>((counts, id) => {
    counts[id] = (counts[id] ?? 0) + 1;
    return counts;
  }, {}), [cardIds]);
  const rarityCounts = useMemo(() => {
    const counts = Object.fromEntries(COMPLEX_DECK_RARITIES.map((rarity) => [rarity, 0])) as Record<string, number>;
    for (const id of cardIds) {
      const card = cardById.get(id);
      if (card) counts[rarityOf(card)] = (counts[rarityOf(card)] ?? 0) + 1;
    }
    return counts;
  }, [cardById, cardIds]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const abilityNames = new Map<string, typeof ALL_COMPLEX_ABILITIES_ALPHABETICAL[number]>(
      ALL_COMPLEX_ABILITIES_ALPHABETICAL.map((ability) => [ability.id, ability]),
    );
    const result = pool.filter((card) => {
      const rarity = rarityOf(card);
      const category = card.category ?? 'Animal';
      const elements = elementsOf(card);
      const ability = abilityNames.get(abilityIdOf(card) ?? '');
      if (filters.rarity !== 'all' && rarity !== filters.rarity) return false;
      if (filters.type !== 'all' && category !== filters.type) return false;
      if (filters.element !== 'all' && !elements.includes(filters.element)) return false;
      const fakimalOnly = ability && 'fakimalOnly' in ability && ability.fakimalOnly;
      if (filters.abilitySet === 'regular' && fakimalOnly) return false;
      if (filters.abilitySet === 'fakimal' && !fakimalOnly) return false;
      if (filters.ability !== 'all' && abilityIdOf(card) !== filters.ability) return false;
      if (!needle) return true;
      return `${card.name} ${rarity} ${category} ${elements.join(' ')} ${ability?.name ?? ''} ${ability?.description ?? ''}`
        .toLocaleLowerCase().includes(needle);
    });
    return sortRogueliteEditorCards(result, sort, selectedCounts);
  }, [filters, pool, query, sort, selectedCounts]);

  const pageSize = 20;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.max(0, Math.min(pageCount - 1, pageIndex));
  const pageItems = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const setFilter = (key: keyof Filters, value: string) => {
    setFilters((current) => {
      if (key === 'abilitySet') {
        const nextAbility = current.ability === 'all'
          ? 'all'
          : (value === 'fakimal' && FAKIMAL_ABILITIES.some((ability) => ability.id === current.ability))
            || (value === 'regular' && COMPLEX_ABILITIES_ALPHABETICAL.some((ability) => ability.id === current.ability))
            || value === 'all'
            ? current.ability : 'all';
        return { ...current, abilitySet: value as Filters['abilitySet'], ability: nextAbility };
      }
      return { ...current, [key]: value };
    });
    setPageIndex(0);
  };
  const abilityOptions = abilityPickerCategory === 'fakimal'
    ? FAKIMAL_ABILITIES_ALPHABETICAL
    : COMPLEX_ABILITIES_ALPHABETICAL;
  const filteredAbilityOptions = abilityOptions.filter((ability) => complexAbilityMatchesQuery(ability, abilityQuery));
  const selectedAbility = ALL_COMPLEX_ABILITIES_ALPHABETICAL.find((ability) => ability.id === filters.ability);
  const closeAbilityPicker = () => {
    setAbilityPickerOpen(false);
    setAbilityQuery('');
    requestAnimationFrame(() => abilityFilterButtonRef.current?.focus());
  };
  const openAbilityPicker = () => {
    const fakimalSelected = filters.abilitySet === 'fakimal'
      || FAKIMAL_ABILITIES.some((ability) => ability.id === filters.ability);
    setAbilityPickerCategory(fakimalSelected ? 'fakimal' : 'regular');
    setAbilityQuery('');
    setAbilityPickerOpen(true);
  };
  const setAbilityFilter = (abilityId: string) => {
    setFilters((current) => {
      if (abilityId === 'all') return { ...current, abilitySet: 'all', ability: 'all' };
      if (abilityId === 'fakimal') return { ...current, abilitySet: 'fakimal', ability: 'all' };
      const isFakimal = FAKIMAL_ABILITIES.some((ability) => ability.id === abilityId);
      return { ...current, abilitySet: isFakimal ? 'fakimal' : 'regular', ability: abilityId };
    });
    setPageIndex(0);
    closeAbilityPicker();
  };
  useEffect(() => {
    if (!abilityPickerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeAbilityPicker();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [abilityPickerOpen]);
  const addCard = (card: RogueliteEditorCard) => {
    const reason = rogueliteDeckAdditionBlockReason(cardIds, card, pool, battlesWon);
    if (reason) {
      setNotice(reason);
      return;
    }
    onCardIdsChange([...cardIds, card.id]);
    setNotice('');
  };
  const removeCard = (index: number) => onCardIdsChange(cardIds.filter((_, itemIndex) => itemIndex !== index));
  const removeCardCopy = (cardId: string) => {
    const index = cardIds.indexOf(cardId);
    if (index >= 0) removeCard(index);
  };
  const buildDraft = (mode: 'fill' | 'randomize') => {
    const next = createRogueliteDeckDraft(pool, cardIds, mode, Math.random, 16, battlesWon);
    onCardIdsChange(next);
    const replacedCount = cardIds.filter((id) => !next.includes(id)).length;
    setNotice(next.length === 16
      ? mode === 'fill'
        ? replacedCount > 0
          ? `Auto-fill replaced ${replacedCount} card${replacedCount === 1 ? '' : 's'} to complete a legal deck.`
          : 'Run-earned cards added to fill the deck.'
        : 'A new run-only deck is ready.'
      : `Only ${next.length} distinct run cards fit this deck. Remove a conflicting card or randomize.`);
  };
  const renderPager = (position: 'top' | 'bottom') => filtered.length ? <nav className="complex-card-pager" aria-label={`Roguelite card pages ${position}`}>
    <button type="button" className="btn secondary" onClick={() => setPageIndex(Math.max(0, page - 1))} disabled={page === 0} data-testid={`button-rogue-editor-previous-${position}`}><ChevronLeft size={14} />Previous</button>
    <span aria-live="polite" data-testid={`text-rogue-editor-page-${position}`}>Page {page + 1} of {pageCount} · {page * pageSize + 1}–{Math.min(filtered.length, (page + 1) * pageSize)} of {filtered.length}</span>
    <button type="button" className="btn secondary" onClick={() => setPageIndex(Math.min(pageCount - 1, page + 1))} disabled={page >= pageCount - 1} data-testid={`button-rogue-editor-next-${position}`}>Next<ChevronRight size={14} /></button>
  </nav> : null;

  return <div className="complex-decks rogue-complex-deck-editor" data-testid="panel-rogue-deck-editor">
    <div className="complex-deck-layout">
       <section className="panel complex-deck-slots" aria-labelledby="rogue-editor-slots-heading">
        <div className="complex-deck-section-heading">
          <div><div className="eyebrow">Your run roster</div><h2 id="rogue-editor-slots-heading">Deck cards</h2></div>
          <span className="complex-deck-count" data-testid="value-rogue-draft-count">{cardIds.length}/16</span>
        </div>
         <p className="row-sub" data-testid="text-rogue-rarity-limits">
            Deck rules for this run: up to {rarityLimit} cards per rarity, plus one extra in one rarity. Mythical cards are limited to three, or four if Mythical uses that bonus; each Mythical must have a different ability.
         </p>
        <div className="complex-deck-art-preview" role="group" aria-label="Visual preview of the 16-card Roguelite deck" data-testid="grid-rogue-deck-art">
          {Array.from({ length: 16 }, (_, index) => {
            const card = cardById.get(cardIds[index] ?? '');
            return <div key={`rogue-editor-art-${index}-${card?.id ?? 'empty'}`} className={`complex-deck-art-item ${card ? 'filled' : 'empty'}`} data-rarity={card ? rarityOf(card) : undefined} title={card ? `Slot ${index + 1}: ${card.name}` : `Empty slot ${index + 1}`}>
              {card ? <RogueCardArtPreview card={card} /> : <span aria-hidden="true">{index + 1}</span>}
              {card && <span className="complex-deck-art-rarity"><RaritySymbol rarity={rarityOf(card)} size={12} /></span>}
              {card && <span className="complex-deck-art-number" aria-hidden="true">{index + 1}</span>}
            </div>;
          })}
        </div>
        <div className="complex-deck-rarity-counts" aria-label="Rarity counts in this run deck">
          {CARD_RARITIES.map((rarity) => <div className="complex-deck-rarity-count" key={rarity} data-rarity={rarity}>
            <RaritySymbol rarity={rarity} size={17} /><span>{RARITY_LABEL[rarity] ?? rarity}</span><b>{rarityCounts[rarity] ?? 0}</b>
          </div>)}
        </div>
        <div className="complex-deck-grid" data-testid="grid-rogue-deck">
          {Array.from({ length: 16 }, (_, index) => {
            const card = cardById.get(cardIds[index] ?? '');
            const ability = ALL_COMPLEX_ABILITIES_ALPHABETICAL.find((item) => item.id === (card ? abilityIdOf(card) : null));
            return <article key={`rogue-editor-slot-${index}-${card?.id ?? 'empty'}`} className={`complex-deck-slot ${card ? 'filled' : ''}`} data-rarity={card ? rarityOf(card) : undefined} data-testid={`rogue-deck-slot-${index + 1}`}>
              {card ? <>
                <div className="complex-deck-slot-top">
                  <span className="complex-deck-slot-labels"><span className="complex-deck-slot-number">{index + 1}</span><RaritySymbol rarity={rarityOf(card)} size={15} /><span>{RARITY_LABEL[rarityOf(card)] ?? rarityOf(card)}</span></span>
                  <button type="button" className="complex-remove" aria-label={`Remove ${card.name} from slot ${index + 1}`} onClick={() => removeCard(index)} disabled={busy} data-testid={`button-rogue-remove-slot-${index + 1}`}><Minus size={14} /></button>
                </div>
                <strong>{card.name}</strong>
                <div className="complex-deck-meta">{card.is_golden ? 'Golden finish · ' : card.is_monochrome ? 'Monochrome finish · ' : ''}{elementsOf(card).join(' · ') || 'No element'} · {complexPowerPotentialLabel(rarityOf(card))}</div>
                <div className="complex-deck-ability"><b>{ability?.name ?? 'No ability'}</b><span>{ability?.description ?? abilityIdOf(card) ?? 'This card has no ability.'}</span></div>
              </> : <><span className="complex-empty-number">{index + 1}</span><span>Choose a card</span></>}
            </article>;
          })}
        </div>
        {cardIds.length !== 16 && <div className="notice" role="status">Choose exactly 16 cards before saving.</div>}
        {currentDeckIssues.some((issue) => !issue.includes('must contain exactly 16 cards')) && <div className="notice error" role="alert" data-testid="text-rogue-deck-rule-error">{currentDeckIssues.find((issue) => !issue.includes('must contain exactly 16 cards'))}</div>}
        {notice && <div className="notice success" role="status" data-testid="text-rogue-editor-message">{notice}</div>}
        <div className="complex-deck-actions">
          <button type="button" className="btn" onClick={onSave} disabled={busy || cardIds.length !== 16 || currentDeckIssues.length > 0} data-testid="button-rogue-save-deck">{busy ? 'Saving…' : <><Check size={16} />Save run deck</>}</button>
          <button type="button" className="btn secondary" onClick={() => { onCardIdsChange([]); setNotice(''); }} disabled={busy || cardIds.length === 0} data-testid="button-rogue-clear-deck">Clear deck</button>
          <button type="button" className="btn ghost" onClick={onCancel} disabled={busy} data-testid="button-rogue-cancel-deck">Cancel</button>
        </div>
        <div className="rogue-deck-editor-name-footer">
          <button type="button" className="btn secondary" onClick={onRenameDeck} disabled={busy} data-testid="button-rename-rogue-deck-editor-bottom"><Pencil size={15} />Rename deck</button>
          {renameDeckForm}
        </div>
      </section>

      <section className="panel complex-card-pool" aria-labelledby="rogue-editor-pool-heading">
        <div className="complex-deck-section-heading"><div><div className="eyebrow">Run-earned cards only</div><h2 id="rogue-editor-pool-heading">Your collection</h2></div><span className="complex-deck-count">{pool.length}</span></div>
        <div className="complex-deck-autofill">
          <div><strong>Build your deck</strong><span>Auto-fill keeps your picks when they fit; randomize chooses a fresh deck from distinct cards earned during this run.</span></div>
          <div className="complex-deck-autofill-actions">
            <button type="button" className="btn secondary" onClick={() => buildDraft(cardIds.length >= 16 ? 'randomize' : 'fill')} disabled={busy || pool.length === 0} data-testid="button-rogue-autofill"><Dices size={15} />Auto-fill</button>
            <button type="button" className="btn secondary" onClick={() => buildDraft('randomize')} disabled={busy || pool.length === 0} data-testid="button-rogue-randomize-deck"><Shuffle size={15} />Randomize deck</button>
          </div>
        </div>
        <label className="complex-card-search"><Search size={17} /><input value={query} onChange={(event) => { setQuery(event.target.value); setPageIndex(0); }} placeholder="Search cards or abilities" aria-label="Search cards earned during this Roguelite run" data-testid="input-rogue-editor-search" /></label>
        <div className="complex-card-filters" aria-label="Filter and sort run-earned cards">
          <label className="field"><span>Rarity</span><select className="select" value={filters.rarity} onChange={(event) => setFilter('rarity', event.target.value)} data-testid="select-rogue-filter-rarity"><option value="all">Any rarity</option>{CARD_RARITIES.map((rarity) => <option value={rarity} key={rarity}>{RARITY_LABEL[rarity] ?? rarity}</option>)}</select></label>
          <label className="field"><span>Card type</span><select className="select" value={filters.type} onChange={(event) => setFilter('type', event.target.value)} data-testid="select-rogue-filter-type"><option value="all">All run card types</option><option value="Animal">Animals</option><option value="Fusion">Fusions</option><option value="Fakimal">Fakimals</option></select></label>
          <label className="field"><span>Element</span><select className="select" value={filters.element} onChange={(event) => setFilter('element', event.target.value)} data-testid="select-rogue-filter-element"><option value="all">Any element</option>{['Air', 'Water', 'Earth'].map((element) => <option value={element} key={element}>{element}</option>)}</select></label>
          <div className="field">
            <span id="rogue-ability-filter-label">Ability</span>
            <button
              ref={abilityFilterButtonRef}
              type="button"
              className="select complex-ability-filter-trigger"
              aria-haspopup="dialog"
              aria-expanded={abilityPickerOpen}
              aria-controls="rogue-ability-filter-dialog"
              aria-labelledby="rogue-ability-filter-label rogue-ability-filter-value"
              onClick={openAbilityPicker}
              data-testid="select-rogue-filter-ability"
            >
              <span id="rogue-ability-filter-value">
                {filters.ability === 'all' ? filters.abilitySet === 'fakimal' ? 'Any Fakimal ability' : 'Any ability' : selectedAbility?.name ?? filters.ability.replaceAll('_', ' ')}
              </span>
              <ChevronDown size={15} aria-hidden="true" />
            </button>
          </div>
          <label className="field"><span>Sort cards by</span><select className="select" value={sort} onChange={(event) => { setSort(event.target.value as RogueliteEditorSortMode); setPageIndex(0); }} data-testid="select-rogue-sort">
            <option value="name">Name · A–Z</option>
            <option value="rarity">Rarity · Common first</option>
            <option value="rarity-desc">Rarity · Mythical first</option>
            <option value="available">Available to add</option>
            <option value="in-deck">Already in deck · Most first</option>
            <option value="type">Card type</option>
            <option value="element">Element</option>
            <option value="ability">Ability</option>
          </select></label>
        </div>
        <div className="complex-card-pool-status"><span>{filtered.length} cards match{query || Object.values(filters).some((value) => value !== 'all') ? ' · filters active' : ''}</span>
          {(query || Object.values(filters).some((value) => value !== 'all')) && <button type="button" className="text-link" onClick={() => { setQuery(''); setFilters(EMPTY_FILTERS); setPageIndex(0); }} data-testid="button-rogue-clear-filters">Clear filters</button>}
        </div>
        {renderPager('top')}
        <div className="complex-card-list" data-testid="list-rogue-run-cards">
          {pageItems.map((card) => {
            const selected = selectedCounts[card.id] ?? 0;
            const blockReason = rogueliteDeckAdditionBlockReason(cardIds, card, pool, battlesWon);
            const ability = ALL_COMPLEX_ABILITIES_ALPHABETICAL.find((item) => item.id === abilityIdOf(card));
            const elements = elementsOf(card);
            return <article className="complex-card-option" key={card.id} data-rarity={rarityOf(card)} data-testid={`rogue-run-card-option-${card.id}`}>
              <div className="complex-card-option-copy">
                <div className="complex-card-tags"><span>{RARITY_LABEL[rarityOf(card)] ?? rarityOf(card)}</span><span>{card.category ?? 'Animal'}</span>{card.is_golden && <span>Golden finish</span>}{card.is_monochrome && <span>Monochrome finish</span>}{elements.map((element) => <span key={element}>{element}</span>)}</div>
                <strong>{card.name}</strong>
                <span className="complex-card-power">{complexPowerPotentialLabel(rarityOf(card))} · {selected ? 'In deck' : blockReason ? 'Unavailable' : 'Available'}</span>
                <b className="complex-card-ability">{ability?.name ?? 'Ability unavailable'}</b>
                <span className="complex-card-description">{ability?.description ?? abilityIdOf(card) ?? 'This card has no ability assigned.'}</span>
                {!selected && blockReason && <span className="complex-card-block-reason" role="note">{blockReason}</span>}
              </div>
              <div className="complex-card-option-actions">
                <button type="button" className="btn secondary complex-add-button" onClick={() => addCard(card)} disabled={busy || Boolean(blockReason)} aria-label={selected ? `${card.name} is in the deck` : blockReason ? `Cannot add ${card.name}: ${blockReason}` : `Add ${card.name} to the deck`} title={blockReason ?? undefined} data-testid={`button-rogue-add-card-${card.id}`}><Plus size={16} />{selected ? 'In deck' : 'Add'}</button>
                <RogueCardArtPreview card={card} />
                <button
                  type="button"
                  className="btn secondary complex-remove-copy-button"
                  onClick={() => removeCardCopy(card.id)}
                  disabled={busy || selected === 0}
                  aria-label={`Remove ${card.name} from the deck`}
                  data-testid={`button-rogue-remove-copy-${card.id}`}
                ><Minus size={14} />Remove</button>
              </div>
            </article>;
          })}
          {!filtered.length && <p className="row-sub">{pool.length ? 'No run-earned cards match these filters.' : 'No cards have been earned during this run.'}</p>}
        </div>
        {renderPager('bottom')}
      </section>
    </div>
    {abilityPickerOpen && <div className="complex-ability-overlay" onClick={closeAbilityPicker}>
      <section
        className="complex-ability-dialog"
        id="rogue-ability-filter-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rogue-ability-filter-title"
        onClick={(event) => event.stopPropagation()}
        data-testid="dialog-rogue-ability-filter"
      >
        <header className="complex-ability-dialog-header">
          <h2 id="rogue-ability-filter-title">Choose an ability to filter cards</h2>
          <button type="button" className="btn secondary complex-ability-close" onClick={closeAbilityPicker} aria-label="Back to deck builder">
            <ArrowLeft size={15} />Back
          </button>
        </header>
        <div className="complex-ability-filter-tabs" role="tablist" aria-label="Ability category">
          <button type="button" role="tab" aria-selected={abilityPickerCategory === 'regular'} onClick={() => { setAbilityQuery(''); setAbilityPickerCategory('regular'); }} data-testid="tab-rogue-ability-regular">Regular abilities</button>
          <button type="button" role="tab" aria-selected={abilityPickerCategory === 'fakimal'} onClick={() => { setAbilityQuery(''); setAbilityPickerCategory('fakimal'); }} data-testid="tab-rogue-ability-fakimal">Fakimal abilities</button>
        </div>
        <label className="complex-card-search">
          <Search size={17} aria-hidden="true" />
          <input value={abilityQuery} onChange={(event) => setAbilityQuery(event.target.value)} placeholder="Search ability names or descriptions" aria-label="Search abilities by name or description" data-testid="input-search-rogue-ability-filter" />
        </label>
        <div className="complex-ability-picker-list" role="group" aria-label="Abilities in alphabetical order" data-testid="list-rogue-ability-filters">
          <button type="button" aria-pressed={filters.ability === 'all' && filters.abilitySet === 'all'} className="complex-ability-select-card complex-ability-any-choice" onClick={() => setAbilityFilter('all')} data-testid="option-rogue-ability-all">
            <span className="complex-ability-select-heading"><strong>Any ability</strong>{filters.ability === 'all' && filters.abilitySet === 'all' && <Check size={18} aria-hidden="true" />}</span>
            <span className="complex-ability-select-description">Show cards with any ability.</span>
          </button>
          {abilityPickerCategory === 'fakimal' && <button type="button" aria-pressed={filters.ability === 'all' && filters.abilitySet === 'fakimal'} className="complex-ability-select-card complex-ability-any-choice" onClick={() => setAbilityFilter('fakimal')} data-testid="option-rogue-ability-fakimal-all">
            <span className="complex-ability-select-heading"><strong>Any Fakimal ability</strong>{filters.ability === 'all' && filters.abilitySet === 'fakimal' && <Check size={18} aria-hidden="true" />}</span>
            <span className="complex-ability-select-description">Show cards with any Fakimal-only ability.</span>
          </button>}
          {filteredAbilityOptions.map((ability) => <button
            type="button"
            aria-pressed={filters.ability === ability.id}
            className="complex-ability-select-card"
            onClick={() => setAbilityFilter(ability.id)}
            key={ability.id}
            data-testid={`option-rogue-ability-${ability.id}`}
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
  </div>;
}
