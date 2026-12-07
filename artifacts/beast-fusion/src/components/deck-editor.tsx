import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'wouter';
import { AlertTriangle, ArrowLeft, Check, ChevronDown, Expand, LayoutGrid, List, Maximize2, Minimize2, Minus, Plus, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import { saveDeck, cardImageUrl, cardDisplayArtPath, cardElements, type CardRecord, type Deck } from '@/lib/beast-db';
import { validateDeck, addBlockReason, autofillLegalDeck, randomLegalDeck, insufficientDiversityMessage, MAX_PER_POWER, MAX_TRIPLES, MAX_TRIPLES_PER_RARITY, DECK_SIZE, POWERS } from '@/lib/deck-rules';
import { filterDeckCards, prioritizeDeckCards, activeFilterCount, EMPTY_DECK_FILTER, type DeckFilter } from '@/lib/deck-filter';
import { ProceduralArt, RaritySymbol, RARITIES, RARITY_LABEL, normalizeRarity } from '@/components/card-traits';
import { CardArtworkMedia } from '@/components/card-artwork-media';
import { CardArtReportButton } from '@/components/card-art-report-button';
import { CardParticles, CosmeticSticker, borderClass, footerClass, nameClass } from '@/components/cosmetics';
import './deck-editor.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const VIEW_KEY = 'bf-deck-editor-view';

function DeckArt({ card, full = false }: { card: CardRecord; full?: boolean }) {
  const path = cardDisplayArtPath(card);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { let live = true; setUrl(null); setFailed(false); if (path) cardImageUrl(path).then((u) => { if (live) setUrl(u); }).catch(() => { if (live) setFailed(true); }); return () => { live = false; }; }, [path]);
  return <span className={`de-art ${full ? 'de-art-full' : ''} ${card.element.toLowerCase()} cos-art-host`}>
    {url && !failed ? <CardArtworkMedia src={url} path={path} alt={`Artwork of ${card.name}`} loading={full ? 'eager' : 'lazy'} onError={() => setFailed(true)} />
      : <ProceduralArt species={card.species || card.name} seed={card.art_seed} element={card.element} secondary={card.secondary_element} />}
    <CardParticles cosmetics={card.cosmetics} />
    <CosmeticSticker cosmetics={card.cosmetics} size={full ? 'md' : 'sm'} />
  </span>;
}

type ChipOpt = { group: keyof DeckFilter; value: string; label: string; groupLabel: string };
const SIZE_KEY = 'bf-deck-editor-size';
const sameCounts = (a: Record<string, number>, b: Record<string, number>) => {
  const ka = Object.keys(a).filter((k) => a[k] > 0); const kb = Object.keys(b).filter((k) => b[k] > 0);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
};

export function DeckEditor({ deck, cards, close, refresh, notify, messageOf }: { deck: Deck | null; cards: CardRecord[]; close: () => void; refresh: () => void; notify: Notify; messageOf: (e: unknown) => string }) {
  const initialName = deck?.name || 'Untitled roster';
  const [initialCounts] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    for (const id of deck?.card_ids || []) initial[id] = (initial[id] || 0) + 1;
    return initial;
  });
  const [name, setName] = useState(initialName);
  const [counts, setCounts] = useState<Record<string, number>>(initialCounts);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<DeckFilter>(EMPTY_DECK_FILTER);
  const [showFilters, setShowFilters] = useState(false);
  const [optQuery, setOptQuery] = useState('');
  const [viewing, setViewing] = useState<CardRecord | null>(null);
  const [selectedDeckCardId, setSelectedDeckCardId] = useState<string | null>(null);
  const [lastRemovedCardId, setLastRemovedCardId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<null | { after?: () => void }>(null);
  const dismissedFingerprint = useRef<string | null>(null);
  const deckCardPressTimer = useRef<number | null>(null);
  const deckCardLongPressResetTimer = useRef<number | null>(null);
  const deckCardLongPressFired = useRef(false);
  const [, setLocation] = useLocation();
  const [view, setView] = useState<'grid' | 'list'>(() => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; } });
  const [large, setLarge] = useState<boolean>(() => { try { return localStorage.getItem(SIZE_KEY) !== 'compact'; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view); } catch { /* ignore */ } }, [view]);
  useEffect(() => { try { localStorage.setItem(SIZE_KEY, large ? 'large' : 'compact'); } catch { /* ignore */ } }, [large]);
  const total = Object.values(counts).reduce((n, v) => n + v, 0);
  const cardIds = Object.entries(counts).flatMap(([id, count]) => Array.from({ length: count }, () => id));
  const check = validateDeck(cardIds, cards);
  const elementCounts = { Air: 0, Water: 0, Earth: 0 };
  const cardsById = new Map(cards.map((card) => [card.id, card]));
  for (const [id, count] of Object.entries(counts)) {
    const card = cardsById.get(id);
    if (!card) continue;
    for (const element of cardElements(card)) elementCounts[element] += count;
  }
  const diversity = insufficientDiversityMessage(cards);
  const shown = useMemo(() => {
    const filtered = filterDeckCards(cards, filter, counts);
    return view === 'list' ? prioritizeDeckCards(filtered, counts) : filtered;
  }, [cards, filter, counts, view]);
  const nFilters = activeFilterCount(filter);
  const set = <K extends keyof DeckFilter>(k: K, v: DeckFilter[K]) => setFilter((f) => ({ ...f, [k]: v }));
  const adjust = (card: CardRecord, delta: number) => setCounts((old) => {
    const next = { ...old }; const value = (next[card.id] || 0) + delta;
    if (delta > 0 && addBlockReason(card, Object.entries(old).flatMap(([id, n]) => Array.from({ length: n }, () => id)), cards)) return old;
    if (value <= 0) delete next[card.id]; else if (value <= card.copies) next[card.id] = value;
    return next;
  });
  const removeDeckSlot = (cardId: string) => {
    if (!(counts[cardId] > 0)) return;
    setLastRemovedCardId(cardsById.has(cardId) ? cardId : null);
    setCounts((old) => {
      const next = { ...old };
      if ((next[cardId] ?? 0) <= 1) delete next[cardId];
      else next[cardId] -= 1;
      return next;
    });
    setSelectedDeckCardId(null);
  };
  const removeOne = (card: CardRecord) => removeDeckSlot(card.id);
  const lastRemovedCard = lastRemovedCardId ? cardsById.get(lastRemovedCardId) ?? null : null;
  const undoBlockedReason = lastRemovedCard ? addBlockReason(lastRemovedCard, cardIds, cards) : '';
  const undoLastRemoval = () => {
    if (!lastRemovedCard || undoBlockedReason) return;
    adjust(lastRemovedCard, 1);
    setLastRemovedCardId(null);
    setSelectedDeckCardId(null);
  };
  const beginDeckCardPress = (event: ReactPointerEvent<HTMLButtonElement>, card: CardRecord) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    deckCardLongPressFired.current = false;
    if (deckCardLongPressResetTimer.current !== null) window.clearTimeout(deckCardLongPressResetTimer.current);
    if (deckCardPressTimer.current !== null) window.clearTimeout(deckCardPressTimer.current);
    deckCardPressTimer.current = window.setTimeout(() => {
      deckCardLongPressFired.current = true;
      setViewing(card);
      deckCardLongPressResetTimer.current = window.setTimeout(() => {
        deckCardLongPressFired.current = false;
        deckCardLongPressResetTimer.current = null;
      }, 900);
    }, 520);
  };
  const cancelDeckCardPress = () => {
    if (deckCardPressTimer.current !== null) {
      window.clearTimeout(deckCardPressTimer.current);
      deckCardPressTimer.current = null;
    }
  };
  useEffect(() => () => {
    cancelDeckCardPress();
    if (deckCardLongPressResetTimer.current !== null) window.clearTimeout(deckCardLongPressResetTimer.current);
  }, []);
  const autoFill = () => {
    const picked = autofillLegalDeck(cards, cardIds);
    if (!picked) {
      const partialIssue = check.issues.find((issue) => !issue.startsWith('Deck has '));
      notify(partialIssue || diversity || 'These picks cannot be completed into a legal deck. Remove a card or clear the deck, then try again.', 'error');
      return;
    }
    const next: Record<string, number> = {};
    for (const id of picked) next[id] = (next[id] || 0) + 1;
    setCounts(next);
    setLastRemovedCardId(null);
    setSelectedDeckCardId(null);
    notify(`Added ${picked.length - cardIds.length} card${picked.length - cardIds.length === 1 ? '' : 's'} to your draft.`);
  };
  const randomize = () => {
    const picked = randomLegalDeck(cards);
    if (!picked) { notify(diversity || 'No legal 12-card deck can be built from your collection.', 'error'); return; }
    const next: Record<string, number> = {}; for (const id of picked) next[id] = (next[id] || 0) + 1;
    setCounts(next);
    setLastRemovedCardId(null);
    setSelectedDeckCardId(null);
  };
  const clearAll = () => {
    if (!total) return;
    setCounts({});
    setLastRemovedCardId(null);
    setSelectedDeckCardId(null);
  };
  const dirty = name !== initialName || !sameCounts(counts, initialCounts);
  const canSave = !busy && check.valid && !!name.trim();
  const draftFingerprint = JSON.stringify([
    name,
    Object.entries(counts).sort(([left], [right]) => left.localeCompare(right)),
  ]);
  const draftFingerprintRef = useRef(draftFingerprint);
  draftFingerprintRef.current = draftFingerprint;
  const previousFingerprintRef = useRef(draftFingerprint);
  useEffect(() => {
    if (previousFingerprintRef.current === draftFingerprint) return;
    previousFingerprintRef.current = draftFingerprint;
    dismissedFingerprint.current = null;
  }, [draftFingerprint]);

  // History sentinel so the browser/phone Back button asks before leaving.
  const sentinel = useRef(false);
  const dirtyRef = useRef(dirty); dirtyRef.current = dirty;
  const closeRef = useRef(close); closeRef.current = close;
  const finish = useCallback((after?: () => void) => {
    if (after) { sentinel.current = false; closeRef.current(); after(); return; }
    if (sentinel.current) { sentinel.current = false; window.history.back(); }
    closeRef.current();
  }, []);
  const warningDismissed = () => dismissedFingerprint.current === draftFingerprintRef.current;
  const dismissWarning = () => {
    dismissedFingerprint.current = draftFingerprintRef.current;
    setPrompt(null);
  };
  const requestClose = useCallback((after?: () => void) => {
    if (dirtyRef.current && !warningDismissed()) setPrompt({ after });
    else finish(after);
  }, [finish]);
  useEffect(() => {
    window.history.pushState({ ...(window.history.state || {}), bfDeckEditor: true }, '');
    sentinel.current = true;
    const onPop = () => {
      if (!sentinel.current) return;
      sentinel.current = false;
      if (dirtyRef.current && !warningDismissed()) {
        window.history.pushState({ ...(window.history.state || {}), bfDeckEditor: true }, '');
        sentinel.current = true;
        setPrompt({});
      } else closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (sentinel.current) { sentinel.current = false; window.history.back(); }
    };
  }, []);
  useEffect(() => {
    if (!dirty || warningDismissed()) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onUnload);
    // Intercept in-app link navigation (sidebar, nav) while edits are unsaved.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.closest('.de-dialog')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      e.preventDefault(); e.stopPropagation();
      const href = url.pathname + url.search + url.hash;
      requestClose(() => setLocation(href, { replace: true }));
    };
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true); };
  }, [dirty, draftFingerprint, requestClose, setLocation]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (viewing) setViewing(null);
      else if (prompt) dismissWarning();
      else requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewing, prompt, requestClose]);

  const save = async (after?: () => void) => {
    if (!check.valid || !name.trim()) return;
    setBusy(true);
    try { await saveDeck(name.trim(), cardIds, deck?.id); notify('Roster saved.', 'success'); refresh(); setPrompt(null); finish(after); }
    catch (e) { notify(messageOf(e), 'error'); }
    finally { setBusy(false); }
  };
  const inCount = cards.filter((c) => counts[c.id]).length;

  const options: ChipOpt[] = [
    ...([['all', 'All cards'], ['in', `In deck (${inCount})`], ['out', 'Not in deck']] as const).map(([v, l]) => ({ group: 'membership' as const, value: v, label: l, groupLabel: 'Deck' })),
    ...['all', 'Air', 'Water', 'Earth'].map((v) => ({ group: 'element' as const, value: v, label: v === 'all' ? 'Any element' : v, groupLabel: 'Element' })),
    ...['all', ...RARITIES].map((v) => ({ group: 'rarity' as const, value: v, label: v === 'all' ? 'Any rarity' : RARITY_LABEL[v as keyof typeof RARITY_LABEL], groupLabel: 'Rarity' })),
    ...[['all', 'Animals and Fusions'], ['Animal', 'Animals'], ['Fusion', 'Fusions']].map(([v, l]) => ({ group: 'category' as const, value: v, label: l, groupLabel: 'Type' })),
    ...['all', ...POWERS.map(String)].map((v) => ({ group: 'power' as const, value: v, label: v === 'all' ? 'Any Power' : `Power ${v} · ${check.powerCounts[Number(v)] ?? 0}/${MAX_PER_POWER}`, groupLabel: 'Power' })),
  ];
  const oq = optQuery.trim().toLowerCase();
  const visibleOpts = oq ? options.filter((o) => `${o.groupLabel} ${o.label}`.toLowerCase().includes(oq)) : options;
  const groups = ['Deck', 'Element', 'Rarity', 'Type', 'Power'].map((g) => ({ g, opts: visibleOpts.filter((o) => o.groupLabel === g) })).filter((x) => x.opts.length);
  const activeChips = options.filter((o) => o.value !== 'all' && filter[o.group] === o.value);

  const viewN = viewing ? counts[viewing.id] || 0 : 0;
  const viewReason = viewing ? addBlockReason(viewing, cardIds, cards) : '';

  return createPortal(<div className="overlay de-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) requestClose(); }}><div className="dialog de-dialog" role="dialog" aria-modal="true" aria-labelledby="deck-editor-title">
    <div className="dialog-head"><div><div className="eyebrow">Roster editor · max {MAX_PER_POWER} per Power · max {MAX_TRIPLES} triples · {MAX_TRIPLES_PER_RARITY} per rarity</div><h2 id="deck-editor-title">{deck ? 'Edit deck' : 'Build a deck'}{dirty && <span className="de-unsaved" data-testid="status-unsaved">Unsaved</span>}</h2></div><button type="button" className="btn secondary" onClick={() => requestClose()} aria-label="Back from deck editor" data-testid="button-close-deck-editor"><ArrowLeft size={15} />Back</button></div>

    <div className="de-body">
      <label className="field de-namefield"><span>Deck name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={36} data-testid="input-deck-name" /></label>

      <div className="de-progress" data-testid="deck-progress">
        <div className="de-progress-top"><strong data-testid="text-deck-total">{total}<small>/{DECK_SIZE} cards</small></strong>
          <span className={`de-status ${check.valid ? 'ok' : ''}`} data-testid="status-deck-editor">{check.valid ? 'Ready for the arena' : total < DECK_SIZE ? `${DECK_SIZE - total} more card${DECK_SIZE - total === 1 ? '' : 's'} needed` : 'Needs repair'}</span>
          <span className={`de-trip ${check.triples > MAX_TRIPLES ? 'bad' : ''}`}>Triples {check.triples}/{MAX_TRIPLES}</span>
          <button className="btn secondary de-rand" onClick={autoFill} disabled={!!diversity || total >= DECK_SIZE || check.issues.some((issue) => !issue.startsWith('Deck has '))} title="Keep your current picks and fill the remaining slots." data-testid="button-autofill-simple-deck"><Plus size={14} />Auto-fill</button>
          <button className="btn secondary de-rand" onClick={randomize} disabled={!!diversity} data-testid="button-randomize-deck"><RotateCcw size={14} />Randomize</button></div>
        <div className="de-bar" role="progressbar" aria-valuemin={0} aria-valuemax={DECK_SIZE} aria-valuenow={total} aria-label="Deck size"><span style={{ transform: `scaleX(${Math.min(1, total / DECK_SIZE)})` }} /></div>
        <section className="de-composition" aria-label="Current deck composition" data-testid="deck-composition">
          <div className="de-composition-group">
            <span className="de-composition-label">Elements · cards may count in multiple elements</span>
            <div className="de-composition-chips">{(['Air', 'Water', 'Earth'] as const).map((element) => <span key={element} className={`de-composition-chip el-${element.toLowerCase()}`} data-testid={`deck-element-count-${element.toLowerCase()}`}><i>{element}</i><b>{elementCounts[element]}</b></span>)}</div>
          </div>
          <div className="de-composition-group">
            <span className="de-composition-label">Power counts · tap to filter</span>
            <div className="de-composition-chips">{POWERS.map((p) => { const n = check.powerCounts[p] ?? 0; return <button type="button" key={p} className={`de-composition-chip de-composition-power ${n >= MAX_PER_POWER ? 'full' : ''} ${n > MAX_PER_POWER ? 'over' : ''} ${filter.power === String(p) ? 'on' : ''}`} aria-pressed={filter.power === String(p)} onClick={() => set('power', filter.power === String(p) ? 'all' : String(p))} data-testid={`deck-composition-power-${p}`}><i>P{p}</i><b>{n}/{MAX_PER_POWER}</b></button>; })}</div>
          </div>
        </section>
      </div>
      <section className="de-current-deck" aria-label="Cards currently in this deck" data-testid="current-deck-cards">
        <div className="de-current-head">
          <div><strong>Current deck</strong><span>Tap a card to select it. Hold to enlarge.</span></div>
          <b data-testid="current-deck-count">{total}/{DECK_SIZE}</b>
        </div>
        <div className="de-current-actions">
          <button type="button" className="btn secondary de-current-clear" onClick={clearAll} disabled={!total} data-testid="button-clear-all-simple-deck"><X size={14} />Clear all</button>
          {selectedDeckCardId ? (
            <button type="button" className="btn secondary de-current-remove" onClick={() => removeDeckSlot(selectedDeckCardId)} data-testid="button-remove-selected-deck-card">
              <Minus size={14} />{cardsById.has(selectedDeckCardId) ? `Remove ${cardsById.get(selectedDeckCardId)!.name}` : 'Remove unavailable card'}
            </button>
          ) : <span>Select a card to remove it from the deck.</span>}
          {lastRemovedCard ? (
            <button type="button" className="btn secondary de-current-undo" onClick={undoLastRemoval} disabled={!!undoBlockedReason} title={undoBlockedReason || undefined} data-testid="button-undo-deck-card-removal">
              <RotateCcw size={14} />Re-add {lastRemovedCard.name}
            </button>
          ) : null}
        </div>
        <div className="de-current-grid">
          {Array.from({ length: DECK_SIZE }, (_, index) => {
            const id = cardIds[index];
            const card = id ? cardsById.get(id) : undefined;
            if (!id) return <div className="de-current-slot empty" key={`empty-${index}`} aria-label={`Empty deck slot ${index + 1}`}><span>Empty</span></div>;
            if (!card) return <button
              type="button"
              key={`invalid-deck-card-${index}-${id}`}
              className={`de-current-slot invalid ${selectedDeckCardId === id ? 'selected' : ''}`}
              aria-pressed={selectedDeckCardId === id}
              aria-label={`Unavailable card in deck slot ${index + 1}. Tap to select and remove it.`}
              onClick={() => setSelectedDeckCardId((current) => current === id ? null : id)}
              data-testid={`current-deck-invalid-${index}`}
            >
              <AlertTriangle size={17} />
              <b>Unavailable card</b>
              <small>Remove this slot</small>
            </button>;
            const selected = selectedDeckCardId === card.id;
            return <button
              type="button"
              key={`deck-card-${index}-${card.id}`}
              className={`de-current-slot ${selected ? 'selected' : ''}`}
              aria-pressed={selected}
              aria-label={`${card.name}, ${RARITY_LABEL[normalizeRarity(card.rarity)]}, Power ${card.power}. Tap to select; hold to enlarge.`}
              title="Tap to select · Hold to enlarge"
              data-testid={`current-deck-card-${index}`}
              onPointerDown={(event) => beginDeckCardPress(event, card)}
              onPointerUp={cancelDeckCardPress}
              onPointerCancel={cancelDeckCardPress}
              onPointerLeave={cancelDeckCardPress}
              onContextMenu={(event) => event.preventDefault()}
              onClick={() => {
                if (deckCardLongPressFired.current) {
                  deckCardLongPressFired.current = false;
                  return;
                }
                setSelectedDeckCardId(current => current === card.id ? null : card.id);
              }}
            >
              <span className="de-current-art"><DeckArt card={card} /></span>
              <span className="de-current-copy"><b>{card.name}</b><small>{RARITY_LABEL[normalizeRarity(card.rarity)]} · P{card.power}</small></span>
            </button>;
          })}
        </div>
      </section>
      {diversity && <div className="notice" data-testid="text-deck-diversity">{diversity}</div>}
      {total >= DECK_SIZE && !check.valid && <div className="notice error" data-testid="text-deck-editor-issues">{check.issues.join(' ')}</div>}

      <div className="de-filters" role="search">
        <div className="de-mainrow">
          <label className="de-search"><Search size={15} /><input className="input" placeholder="Search name, nickname or species" value={filter.query} onChange={(e) => set('query', e.target.value)} aria-label="Search cards" data-testid="input-deck-search" />{filter.query && <button type="button" className="de-search-x" onClick={() => set('query', '')} aria-label="Clear search"><X size={14} /></button>}</label>
          <button type="button" className={`btn secondary de-ftoggle ${nFilters ? 'has' : ''}`} onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters} aria-controls="deck-adv-filters" data-testid="button-toggle-filters"><SlidersHorizontal size={14} /><span>Filters</span>{nFilters > 0 && <b className="de-fbadge">{nFilters}</b>}<ChevronDown size={14} className={`de-chev ${showFilters ? 'up' : ''}`} /></button>
          <button type="button" className="btn secondary de-view" onClick={() => setView((v) => v === 'grid' ? 'list' : 'grid')} aria-label={view === 'grid' ? 'Switch to list view' : 'Switch to grid view'} data-testid="button-toggle-view">{view === 'grid' ? <><List size={14} /><span>List</span></> : <><LayoutGrid size={14} /><span>Grid</span></>}</button>
          {view === 'grid' && <button type="button" className="btn secondary de-view" onClick={() => setLarge((v) => !v)} aria-label={large ? 'Use compact cards' : 'Use large cards'} data-testid="button-toggle-size">{large ? <><Minimize2 size={14} /><span>Compact</span></> : <><Maximize2 size={14} /><span>Large</span></>}</button>}
        </div>
        {showFilters && <div className="de-adv" id="deck-adv-filters">
          <label className="de-search de-optsearch"><Search size={14} /><input className="input" placeholder="Find a filter, e.g. rare, water, power 7" value={optQuery} onChange={(e) => setOptQuery(e.target.value)} aria-label="Search filter options" data-testid="input-filter-search" /></label>
          {groups.map(({ g, opts }) => <div className="de-fgroup" key={g}><span className="de-powlabel">{g}</span><div className="de-chips">{opts.map((o) => { const on = filter[o.group] === o.value; return <button type="button" key={o.group + o.value} className={`de-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set(o.group, (o.group === 'membership' ? o.value as DeckFilter['membership'] : o.value))} data-testid={`filter-${o.group}-${o.value}`}>{on && <Check size={12} />}{o.label}</button>; })}</div></div>)}
          {!groups.length && <div className="de-count">No filter matches "{optQuery}".</div>}
          <div className="de-adv-foot"><button type="button" className="btn secondary" onClick={() => setShowFilters(false)} data-testid="button-close-filters">Close Filters</button></div>
        </div>}
        <div className="de-tools"><span className="de-count" data-testid="text-filter-count">{shown.length} of {cards.length} shown</span>
          {activeChips.map((o) => <button type="button" key={o.group} className="de-chip on small" onClick={() => set(o.group, 'all')} aria-label={`Remove filter ${o.label}`}>{o.label}<X size={11} /></button>)}
          {nFilters > 0 && <button type="button" className="text-link de-clear" onClick={() => setFilter(EMPTY_DECK_FILTER)} data-testid="button-clear-filters">Clear all</button>}</div>
      </div>

      <div className={`de-cards ${view} ${large ? 'large' : 'compact'}`} data-testid="deck-card-list">
        {shown.map((card) => {
          const n = counts[card.id] || 0; const reason = addBlockReason(card, cardIds, cards); const els = cardElements(card);
          return <div className={`de-card ${n ? 'in' : ''} ${card.is_golden ? 'is-golden' : ''} ${card.is_monochrome ? 'is-monochrome' : ''} ${borderClass(card.cosmetics)} ${footerClass(card.cosmetics, Boolean(card.is_golden || card.is_monochrome))} rarity-${normalizeRarity(card.rarity)}`} key={card.id} data-testid={`deck-card-${card.id}`} data-in-deck={n > 0}>
            <button type="button" className="de-artbtn" onClick={() => setViewing(card)} aria-label={`View full artwork of ${card.name}`} data-testid={`button-view-art-${card.id}`}><DeckArt card={card} /><span className="de-zoom"><Expand size={13} /></span></button>
            <span className="de-flag" data-testid={`status-membership-${card.id}`}>{n ? <><Check size={12} />In deck · {n}</> : 'Not in deck'}</span>
            <div className="de-info">
              <div className={`de-name ${nameClass(card.cosmetics)}`} title={card.name}>{card.name}</div>
              <div className="de-meta"><RaritySymbol rarity={card.rarity} variant={Boolean(card.variant_id || card.standalone_variant_id)} size={13} /><span className="de-pw">P{card.power}</span>{els.map((e) => <i key={e} className={`bt-el ${e.toLowerCase()}`}>{e}</i>)}<span className="de-cat">{card.category}</span></div>
              <div className="de-copies">{n ? <>In deck <b>{n}</b> · {Math.max(0, card.copies - n)} spare for Fusion</> : <>Owned <b>{card.copies}</b> · one Arena slot</>}</div>
              {reason && <div className="de-why" data-testid={`text-block-${card.id}`}>{reason}</div>}
            </div>
            <div className="de-act">
              <button type="button" className="de-btn rm" onClick={() => removeOne(card)} disabled={!n} aria-label={`Remove ${card.name} from deck`} data-testid={`button-remove-card-${card.id}`}><Minus size={14} />Remove</button>
              <button type="button" className="de-btn add" onClick={() => adjust(card, 1)} disabled={!!reason} aria-disabled={!!reason} title={reason || undefined} aria-label={reason ? `Add ${card.name}: ${reason}` : `Add ${card.name} to deck`} data-testid={`button-add-card-${card.id}`}><Plus size={14} />Add</button>
            </div>
          </div>;
        })}
        {!shown.length && <div className="de-empty"><strong>No cards match</strong><span>Selections are kept. Adjust or clear the filters to see more of your collection.</span><button type="button" className="btn secondary" onClick={() => setFilter(EMPTY_DECK_FILTER)}>Clear filters</button></div>}
      </div>
    </div>

    <div className="de-footer"><span className="de-foot-sum">{total}/{DECK_SIZE} · {check.valid ? 'Ready' : 'Not ready'}{dirty ? ' · unsaved' : ''}</span>{!showFilters && <button className="btn secondary" onClick={() => requestClose()} data-testid="button-cancel-deck">Cancel</button>}<button className="btn" onClick={() => void save()} disabled={!canSave} data-testid="button-save-deck">{busy ? 'Saving...' : 'Save 12-card deck'}<Check size={15} /></button></div>

    {viewing && createPortal(<div className="de-viewer" role="dialog" aria-modal="true" aria-label={`${viewing.name} artwork`} onMouseDown={(e) => { if (e.target === e.currentTarget) setViewing(null); }} data-testid="deck-art-viewer">
      <div className={`de-viewer-card rarity-${normalizeRarity(viewing.rarity)} ${viewing.is_golden ? 'is-golden' : ''} ${viewing.is_monochrome ? 'is-monochrome' : ''} ${borderClass(viewing.cosmetics)} ${footerClass(viewing.cosmetics, Boolean(viewing.is_golden || viewing.is_monochrome))}`}>
        <button type="button" className="btn secondary de-viewer-x" onClick={() => setViewing(null)} aria-label="Back to deck editor" data-testid="button-close-art"><ArrowLeft size={15} />Back</button>
        <DeckArt card={viewing} full />
        <CardArtReportButton card={viewing} testId={`button-report-deck-card-art-${viewing.id}`} />
        <div className="de-viewer-info">
          <div className={`de-viewer-name ${nameClass(viewing.cosmetics)}`}>{viewing.name}</div>
           <div className="de-meta"><RaritySymbol rarity={viewing.rarity} variant={Boolean(viewing.variant_id || viewing.standalone_variant_id)} size={14} />{RARITY_LABEL[normalizeRarity(viewing.rarity)]}{(viewing.variant_id || viewing.standalone_variant_id) && ' · Variant'}<span className="de-pw">P{viewing.power}</span>{cardElements(viewing).map((e) => <i key={e} className={`bt-el ${e.toLowerCase()}`}>{e}</i>)}<span className="de-cat">{viewing.category}</span></div>
           <div className="de-copies">{viewN ? <>In deck <b>{viewN}</b> · {Math.max(0, viewing.copies - viewN)} spare for Fusion</> : <>Owned <b>{viewing.copies}</b> · one Arena slot</>}{viewReason && <> · <span className="de-why-inline">{viewReason}</span></>}</div>
            <div className="de-act"><button type="button" className="de-btn rm" onClick={() => removeOne(viewing)} disabled={!viewN}><Minus size={14} />Remove</button><button type="button" className="de-btn add" onClick={() => adjust(viewing, 1)} disabled={!!viewReason}><Plus size={14} />Add</button></div>
        </div>
      </div>
    </div>, document.body)}

    {prompt && createPortal(<div className="de-viewer de-confirm-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) dismissWarning(); }}>
      <div className="de-confirm" role="alertdialog" aria-modal="true" aria-labelledby="de-confirm-title" data-testid="dialog-unsaved-changes">
        <div className="de-confirm-head"><AlertTriangle size={20} /><h3 id="de-confirm-title">Unsaved roster changes</h3></div>
        <p>{check.valid && name.trim() ? 'Your deck changes will be lost if you start a match or leave. Save now, or close this warning and decide what to do next.' : `This deck can't be saved yet (${total < DECK_SIZE ? `${DECK_SIZE - total} more card${DECK_SIZE - total === 1 ? '' : 's'} needed` : !name.trim() ? 'name required' : 'rules not met'}). Close this warning to keep editing or continue without saving.`}</p>
        <div className="de-confirm-acts">
          <button className="btn secondary" onClick={dismissWarning} autoFocus data-testid="button-stay-editing">Close warning</button>
          <button className="btn" onClick={() => void save(prompt.after)} disabled={!canSave} data-testid="button-save-and-close">{busy ? 'Saving...' : 'Save and continue'}<Check size={15} /></button>
        </div>
      </div>
    </div>, document.body)}
  </div></div>, document.body);
}
