import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft } from 'lucide-react';
import { playerErrorMessage } from '@/lib/player-message';
import { cardElements, cardHasElement, type CardRecord, type ElementType } from '@/lib/beast-db';
import { getCarePetLevels } from '@/lib/care-db';
import { ElementPills, RARITIES, RARITY_LABEL, RarityBadge, normalizeRarity } from './card-traits';

type PetSort = 'level' | 'rarity' | 'element' | 'recent';
export function CarePetPicker({ userId, slotNumber, cards, currentCardId, assignedCardIds = [], liveLevels, busy, renderArt, onAssign, onCancel }: {
  userId: string; slotNumber: number; cards: CardRecord[]; currentCardId?: string; assignedCardIds?: string[];
  liveLevels: Record<string, number>; busy: boolean; renderArt: (card: CardRecord) => ReactNode;
  onAssign: (cardId: string) => void; onCancel: () => void;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<PetSort>('recent');
  const [rarity, setRarity] = useState('all');
  const [element, setElement] = useState('all');
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState(0);
  const petGridRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef(onCancel);
  const busyRef = useRef(busy);
  cancelRef.current = onCancel;
  busyRef.current = busy;
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busyRef.current) cancelRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(''); setLevels({});
    void getCarePetLevels(userId).then(result => { if (!cancelled) setLevels(result); })
      .catch(e => { if (!cancelled) {
        setError(playerErrorMessage(e, 'Could not load pet levels.'));
        setSort(current => current === 'level' ? 'recent' : current);
      } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [userId, retry]);
  const levelOf = (card: CardRecord) => liveLevels[card.id] ?? levels[card.id] ?? 1;
  const displayed = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return cards.filter(card => (!needle || `${card.name} ${card.pet_nickname ?? ''}`.toLocaleLowerCase().includes(needle))
      && (rarity === 'all' || normalizeRarity(card.rarity) === rarity)
      && (element === 'all' || cardHasElement(card, element as ElementType))
      && (!assignedCardIds.includes(card.id) || card.id === currentCardId))
      .sort((a, b) => {
        let difference = 0;
        if (sort === 'level' && !loading && !error) difference = (liveLevels[b.id] ?? levels[b.id] ?? 1) - (liveLevels[a.id] ?? levels[a.id] ?? 1);
        if (sort === 'rarity') difference = RARITIES.indexOf(normalizeRarity(b.rarity)) - RARITIES.indexOf(normalizeRarity(a.rarity));
        if (sort === 'element') difference = [...cardElements(a)].sort().join(',').localeCompare([...cardElements(b)].sort().join(','));
        if (sort === 'recent') difference = (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0);
        return difference || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
      });
  }, [cards, query, rarity, element, sort, loading, error, liveLevels, levels, assignedCardIds, currentCardId]);
  const pageSize = 20;
  const pageCount = Math.max(1, Math.ceil(displayed.length / pageSize));
  const visiblePage = Math.min(page, pageCount - 1);
  const pageCards = displayed.slice(visiblePage * pageSize, (visiblePage + 1) * pageSize);
  const activeFilterCount = Number(sort !== 'recent') + Number(rarity !== 'all') + Number(element !== 'all');
  const resetPage = () => setPage(0);
  useEffect(() => { if (petGridRef.current) petGridRef.current.scrollTop = 0; }, [visiblePage, query, sort, rarity, element]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="care-picker-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel(); }}>
    <section className="care-picker care-slot-picker care-picker-dialog" role="dialog" aria-modal="true"
      data-testid="panel-care-slot-picker" data-slot-number={slotNumber}
      aria-labelledby={`care-picker-title-${slotNumber}`} onPointerDown={(event) => event.stopPropagation()}>
    <div className="section-head care-picker-dialog-head">
      <div><div className="eyebrow">Choose a creature</div><h3 id={`care-picker-title-${slotNumber}`}>Assign to slot {slotNumber}</h3></div>
      <button type="button" className="btn secondary care-picker-close" aria-label="Back to Care Den" onClick={onCancel} disabled={busy}><ArrowLeft size={18} />Back</button>
    </div>
    <p className="care-picker-guidance">Choosing a creature assigns it here and makes it active. Removing a pet from Care Den slots never removes its card from your collection.</p>
    <input className="input" value={query} onChange={e => { setQuery(e.target.value); resetPage(); }}
      placeholder="Find a creature or pet nickname" aria-label="Search creatures for Care Den slot" data-testid="input-care-slot-search" />
    <details className="care-pet-picker-filter-disclosure" data-testid="details-care-pet-filters">
      <summary><span>Sort and filter</span><small>{activeFilterCount ? `${activeFilterCount} active` : 'All creatures'}</small></summary>
      <div className="care-pet-picker-filters">
        <label>Sort<select className="input" value={sort} onChange={e => { setSort(e.target.value as PetSort); resetPage(); }} data-testid="select-care-pet-sort">
          <option value="recent">Most recent</option><option value="level" disabled={loading || !!error}>Pet level</option>
          <option value="rarity">Rarity</option><option value="element">Element A–Z</option>
        </select></label>
        <label>Rarity<select className="input" value={rarity} onChange={e => { setRarity(e.target.value); resetPage(); }} data-testid="select-care-pet-rarity">
          <option value="all">All rarities</option>{RARITIES.map(value => <option key={value} value={value}>{RARITY_LABEL[value]}</option>)}
        </select></label>
        <label>Element<select className="input" value={element} onChange={e => { setElement(e.target.value); resetPage(); }} data-testid="select-care-pet-element">
          <option value="all">All elements</option>{['Air', 'Earth', 'Water', 'None'].map(value => <option key={value} value={value}>{value}</option>)}
        </select></label>
      </div>
    </details>
    {loading && <p className="row-sub" role="status">Loading pet levels…</p>}
    {error && <div role="alert" className="care-pet-picker-error"><p>Pet levels could not be loaded. {error}</p>
      <button type="button" className="btn secondary" onClick={() => setRetry(n => n + 1)}>Retry pet levels</button></div>}
    <p className="row-sub" aria-live="polite">{displayed.length} matching creature{displayed.length === 1 ? '' : 's'} · Showing up to 20 per page</p>
    {displayed.length ? <div className="care-pick-grid" ref={petGridRef} data-testid="list-care-slot-pets">{pageCards.map(card => {
      const current = card.id === currentCardId;
      const assigned = assignedCardIds.includes(card.id) && !current;
      return <button key={card.id} type="button" className={`care-pick ${current ? 'on' : ''}`} disabled={busy || current}
        onClick={() => onAssign(card.id)} data-testid={`button-assign-care-${card.id}`}>
        {renderArt(card)}<span className="row-title">{card.name}</span>
        {card.pet_nickname && <span className="care-pick-nickname">{card.pet_nickname}</span>}
        <span className="care-pick-level">{loading ? 'Loading level…' : error && liveLevels[card.id] === undefined ? 'Level unavailable' : `Pet level ${levelOf(card)}`}</span>
        <RarityBadge rarity={card.rarity} /><ElementPills card={card} small />
        <span className="row-sub">{current ? 'Already assigned here' : assigned ? 'Assigned to another slot' : `Power ${card.power}`}</span>
      </button>;
    })}</div> : <p className="row-sub">No matching unassigned creatures. Try different filters.</p>}
    {displayed.length > pageSize && <nav className="care-picker-pages" aria-label="Pet selection pages">
      <button type="button" className="btn secondary" disabled={visiblePage === 0 || busy} onClick={() => setPage(visiblePage - 1)} data-testid="button-care-picker-previous">Previous</button>
      <span aria-live="polite">Page {visiblePage + 1} of {pageCount} · {visiblePage * pageSize + 1}–{Math.min(displayed.length, (visiblePage + 1) * pageSize)} of {displayed.length}</span>
      <button type="button" className="btn secondary" disabled={visiblePage >= pageCount - 1 || busy} onClick={() => setPage(visiblePage + 1)} data-testid="button-care-picker-next">Next</button>
    </nav>}
    </section>
    </div>,
    document.body,
  );
}
