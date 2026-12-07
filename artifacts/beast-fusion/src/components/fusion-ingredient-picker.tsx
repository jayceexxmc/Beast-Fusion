import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import type { CardRecord } from '@/lib/beast-db';
import { isEligibleFusionIngredient } from '@/lib/fusion-ingredient-eligibility';
import { normalizeRarity, RARITIES, RARITY_LABEL } from './card-traits';
import { SpecimenCard } from './specimen-card';
import './fusion-ingredient-picker.css';

type Sort = 'newest' | 'name' | 'name_desc' | 'rarity' | 'power_desc' | 'power' | 'spares';
const ELEMENTS: CardRecord['element'][] = ['Air', 'Water', 'Earth'];
const PAGE_SIZE = 20;
type Props = {
  cards: CardRecord[];
  selected: [string, string, string];
  onChange: (slot: number, cardId: string) => void;
  disabled?: boolean;
};

/** Browsing is local; filters never remove a selected ingredient or alter eligibility. */
export function FusionIngredientPicker({ cards, selected, onChange, disabled = false }: Props) {
  const [search, setSearch] = useState('');
  const [rarity, setRarity] = useState('All');
  const [element, setElement] = useState('All');
  const [sort, setSort] = useState<Sort>('newest');
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return cards.filter(isEligibleFusionIngredient)
      .filter(card => card.name.toLowerCase().includes(query)
      && (rarity === 'All' || normalizeRarity(card.rarity) === rarity)
      && (element === 'All' || [card.element, card.secondary_element, card.tertiary_element].includes(element as CardRecord['element']))).sort((a, b) => {
        const nameOrder = a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
        if (sort === 'name') return nameOrder;
        if (sort === 'name_desc') return -nameOrder;
        if (sort === 'rarity') return RARITIES.indexOf(normalizeRarity(b.rarity)) - RARITIES.indexOf(normalizeRarity(a.rarity)) || nameOrder;
        if (sort === 'power_desc') return b.power - a.power || nameOrder;
        if (sort === 'power') return a.power - b.power || nameOrder;
        if (sort === 'spares') return (b.copies ?? 1) - (a.copies ?? 1) || nameOrder;
        return (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0) || nameOrder;
      });
  }, [cards, search, rarity, element, sort]);

  const options = useMemo(() => {
    if (activeSlot === null) return [];
    const visible = filtered.filter(card => card.id === selected[activeSlot] || !selected.includes(card.id));
    const current = cards.find(card => card.id === selected[activeSlot]);
    return current && !visible.some(card => card.id === current.id) ? [current, ...visible] : visible;
  }, [activeSlot, cards, filtered, selected]);
  const pageCount = Math.max(1, Math.ceil(options.length / PAGE_SIZE));
  const visiblePage = Math.min(page, pageCount - 1);
  const pageCards = options.slice(visiblePage * PAGE_SIZE, (visiblePage + 1) * PAGE_SIZE);
  const hasFilters = !!search || rarity !== 'All' || element !== 'All';

  useEffect(() => {
    if (activeSlot === null) return;
    searchRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setActiveSlot(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSlot]);
  useEffect(() => { if (gridRef.current) gridRef.current.scrollTop = 0; }, [visiblePage, search, rarity, element, sort]);

  const resetPage = () => setPage(0);
  const selectCard = (slot: number, cardId: string) => {
    onChange(slot, cardId);
    setActiveSlot(null);
  };
  const slotLabels = ['First creature', 'Second creature', 'Optional third creature · special recipe'];
  const slotCards = selected.map(id => cards.find(card => card.id === id) ?? null);

  return <>
    <fieldset className="fusion-ingredient-picker" disabled={disabled} data-testid="fusion-ingredient-picker">
      <legend className="sr-only">Find and select fusion ingredients</legend>
      <div className="fusion-ingredient-results">
        <p className="row-sub" role="status" data-testid="text-fusion-ingredient-count">{cards.filter(isEligibleFusionIngredient).length} animals with at least two ungraded copies. Selected ingredients stay available.</p>
        <p className="row-sub">Variants, Golden cards, and Monochrome cards can’t be used as Fusion ingredients.</p>
        <p className="row-sub">Graded copies are excluded. Each ingredient needs two ungraded copies.</p>
      </div>
      <div className="fusion-ingredient-slots">
        {slotLabels.map((label, slot) => {
          const card = slotCards[slot];
          return <div className="fusion-ingredient-slot" key={slot}>
            <span className="fusion-ingredient-slot-label">{label}</span>
            {card ? <SpecimenCard
              item={card}
              onClick={() => setActiveSlot(slot)}
              ariaLabel={`${label}: ${card.name}. Tap to choose a different creature.`}
              testId={`button-fusion-ingredient-${['first', 'second', 'third'][slot]}`}
              artFit="cover"
            /> : <button
              type="button"
              className="fusion-ingredient-slot-empty"
              onClick={() => { setPage(0); setActiveSlot(slot); }}
              data-testid={`button-fusion-ingredient-${['first', 'second', 'third'][slot]}`}
            >
              <Search size={18} />
              <strong>{label}</strong>
              <span>{slot === 2 ? 'Choose an optional third creature' : 'Choose from your collection'}</span>
            </button>}
            {card && <div className="fusion-ingredient-slot-caption">{card.name} · {RARITY_LABEL[normalizeRarity(card.rarity)]} · Power {card.power}</div>}
            {card && <button type="button" className="fusion-ingredient-clear" onClick={() => onChange(slot, '')} data-testid={`button-clear-fusion-ingredient-${['first', 'second', 'third'][slot]}`}>Remove from recipe</button>}
          </div>;
        })}
      </div>
    </fieldset>

    {activeSlot !== null && createPortal(<div className="fusion-ingredient-overlay" onPointerDown={(event) => { if (event.target === event.currentTarget) setActiveSlot(null); }}>
      <section className="fusion-ingredient-dialog" role="dialog" aria-modal="true" aria-labelledby="fusion-ingredient-dialog-title" data-testid="dialog-fusion-ingredient-picker">
        <header className="fusion-ingredient-dialog-header">
          <button type="button" className="btn secondary fusion-ingredient-back" onClick={() => setActiveSlot(null)} data-testid="button-fusion-picker-back"><ArrowLeft size={16} />Back to Fusion Lab</button>
          <div><div className="eyebrow">Your collection</div><h2 id="fusion-ingredient-dialog-title">{slotLabels[activeSlot]}</h2></div>
        </header>
        <label className="fusion-ingredient-search">Search creatures
          <input ref={searchRef} className="input" type="search" value={search} onChange={event => { setSearch(event.target.value); resetPage(); }} placeholder="Search creature names…" data-testid="input-fusion-ingredient-search" />
        </label>
        <div className="fusion-ingredient-filters">
          <label>Rarity<select className="select" value={rarity} onChange={event => { setRarity(event.target.value); resetPage(); }} data-testid="select-fusion-ingredient-rarity">
            <option value="All">All rarities</option>{RARITIES.map(value => <option key={value} value={value}>{RARITY_LABEL[value]}</option>)}
          </select></label>
          <label>Element<select className="select" value={element} onChange={event => { setElement(event.target.value); resetPage(); }} data-testid="select-fusion-ingredient-element">
            <option value="All">All elements</option>{ELEMENTS.map(value => <option key={value}>{value}</option>)}
          </select></label>
          <label>Sort by<select className="select" value={sort} onChange={event => { setSort(event.target.value as Sort); resetPage(); }} data-testid="select-fusion-ingredient-sort">
            <option value="newest">Most recent</option><option value="name">Name: A–Z</option><option value="name_desc">Name: Z–A</option>
            <option value="rarity">Rarity: highest first</option><option value="power_desc">Power: highest first</option><option value="power">Power: lowest first</option><option value="spares">Most spare copies</option>
          </select></label>
        </div>
        <div className="fusion-ingredient-picker-status" role="status" aria-live="polite">
          <span>{options.length} available · Showing up to {PAGE_SIZE} per page</span>
          {hasFilters && <button type="button" className="btn ghost" onClick={() => { setSearch(''); setRarity('All'); setElement('All'); resetPage(); }}>Clear filters</button>}
        </div>
        {options.length > 0 ? <div className="fusion-ingredient-card-grid" ref={gridRef} data-testid="list-fusion-ingredient-cards">
          {pageCards.map(card => {
            const ungraded = Math.max(0, (card.copies ?? 1) - (card.graded_copies?.length ?? 0));
            const selectedElsewhere = selected.some((id, slot) => slot !== activeSlot && id === card.id);
            return <div className={`fusion-ingredient-choice${selected[activeSlot] === card.id ? ' is-current' : ''}`} key={card.id}>
              <SpecimenCard
                item={card}
                onClick={() => selectCard(activeSlot, card.id)}
                ariaLabel={`Select ${card.name}, ${RARITY_LABEL[normalizeRarity(card.rarity)]}, Power ${card.power}, ${ungraded} ungraded copies`}
                testId={`button-select-fusion-ingredient-${card.id}`}
                artFit="cover"
              />
              <span className="fusion-ingredient-choice-meta">{[card.element, card.secondary_element, card.tertiary_element].filter(Boolean).join(' / ')} · {ungraded} ungraded copies</span>
              {selectedElsewhere && <span className="fusion-ingredient-choice-selected">Selected in another slot</span>}
            </div>;
          })}
        </div> : <p className="fusion-ingredient-empty" data-testid="empty-fusion-ingredients">{cards.length ? 'No creatures match these filters. Change or clear them; your selected ingredients are kept.' : 'No ingredients are available yet. You need two ungraded copies of each creature.'}</p>}
        {options.length > 0 && <nav className="fusion-ingredient-pages" aria-label="Fusion ingredient pages">
          <button type="button" className="btn secondary" onClick={() => setPage(visiblePage - 1)} disabled={visiblePage === 0} data-testid="button-fusion-ingredient-previous">Previous</button>
          <span aria-live="polite">Page {visiblePage + 1} of {pageCount} · {visiblePage * PAGE_SIZE + 1}–{Math.min(options.length, (visiblePage + 1) * PAGE_SIZE)} of {options.length}</span>
          <button type="button" className="btn secondary" onClick={() => setPage(visiblePage + 1)} disabled={visiblePage >= pageCount - 1} data-testid="button-fusion-ingredient-next">Next</button>
        </nav>}
      </section>
    </div>, document.body)}
  </>;
}
