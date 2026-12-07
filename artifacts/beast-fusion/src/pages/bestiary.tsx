import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Link } from 'wouter';
import { CardEffectsToggle } from '@/components/card-effects-toggle';
import { CardPageSizeSelect, type CardPageSize } from '@/components/card-page-size-select';
import { ArrowLeft, ArrowRight, BookOpen, Flag, Layers, FlaskConical, Gift, PawPrint, RefreshCw, Search, Sparkles, Star } from 'lucide-react';
import { bestiaryArtCredits, bestiaryCatalog, type BestiaryArtCredit, type BestiaryEntry, type BestiaryKind } from '@/lib/economy-db';
import type { CardRecord, ElementType, Rarity } from '@/lib/beast-db';
import { RARITIES, RARITY_LABEL } from '@/components/card-traits';
import { SpecimenCard } from '@/components/specimen-card';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { CustomCardVisibilityControl } from '@/components/custom-card-visibility';
import { CustomCardComplexAbilityControl } from '@/components/custom-card-complex-ability-control';
import { BestiaryVariants } from '@/components/discovery-art';
import './economy.css';

const errText = playerErrorMessage;
const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '');

function Credits({ entry, artCredit }: { entry: BestiaryEntry; artCredit?: BestiaryArtCredit }) {
  const fusion = entry.category === 'Fusion';
  const lines: React.ReactNode[] = [];
  if (fusion && entry.recipe?.ingredients?.length) lines.push(<div key="r" className="bst-recipe" data-testid={`text-recipe-${entry.id}`} aria-label={`Recipe: ${entry.recipe.ingredients.map((i) => i.name).join(' plus ')}`}>
    {entry.recipe.ingredients.map((i, n) => <span key={`${i.identity}-${n}`} style={{ display: 'contents' }}>{n > 0 && <i>+</i>}<span>{i.name}</span></span>)}
  </div>);
  if (fusion && entry.fusion_founder_username) lines.push(<div key="f" className="bst-credit" data-testid={`text-fusion-founder-${entry.id}`}><Flag size={12} /><span>Discovered by <b>{entry.fusion_founder_username}</b>{entry.fusion_discovered_at && <time>{fmtDate(entry.fusion_discovered_at)}</time>}</span></div>);
  if (entry.mythical_founder_username) lines.push(<div key="m" className="bst-credit myth" data-testid={`text-mythical-founder-${entry.id}`}><Star size={12} /><span>{fusion ? 'Mythical discovered by' : 'Discovered by'} <b>{entry.mythical_founder_username}</b>{entry.mythical_discovered_at && <time>{fmtDate(entry.mythical_discovered_at)}</time>}</span></div>);
  else if (!fusion && entry.rarity === 'mythical') lines.push(<div key="n" className="bst-credit none" data-testid={`text-mythical-unclaimed-${entry.id}`}><Star size={12} /><span>No one has found this Mythical yet</span></div>);
  if (artCredit) lines.push(<div key="art-credit" className="bst-credit art" data-testid={`text-art-credit-${entry.id}`}>
    <BookOpen size={12} />
    <span>Artwork by <b>{artCredit.artist || 'Creator not listed'}</b> · {artCredit.license_name}<br />
      <a href={artCredit.source_page_url} target="_blank" rel="noreferrer">{artCredit.source_provider === 'inaturalist' ? 'iNaturalist observation' : artCredit.source_provider === 'pixabay' ? 'Pixabay photo' : artCredit.source_provider === 'mote' ? 'Mote Animal Encyclopedia' : 'Wikimedia Commons source'}</a>
      {' · '}<a href={artCredit.license_url} target="_blank" rel="noreferrer">License</a>
    </span>
  </div>);
  return lines.length ? <>{lines}</> : null;
}

export function BestiaryPage({ cards }: { cards: CardRecord[] }) {
  const [kind, setKind] = useState<BestiaryKind>('animal');
  const [variantsView, setVariantsView] = useState(false);
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [element, setElement] = useState<ElementType | ''>('');
  const [rarity, setRarity] = useState<Rarity | ''>('');
  const [sortBy, setSortBy] = useState<'catalog' | 'newest'>('catalog');
  const [pageSize, setPageSize] = useState<CardPageSize>(20);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<BestiaryEntry[] | null>(null);
  const [artCredits, setArtCredits] = useState<Record<string, BestiaryArtCredit>>({});
  const [variantSummary, setVariantSummary] = useState<{ owned: number; total: number } | null>(null);
  const [total, setTotal] = useState(0);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [error, setError] = useState('');
  const [customVisibilityChanged, setCustomVisibilityChanged] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const req = useRef(0);

  const owned = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of cards) {
      const d = (c as CardRecord & { discovery_identity?: string | null }).discovery_identity;
      for (const key of new Set([c.source_catalog_id, d, c.fakimal_catalog_id])) if (key) m.set(key, (m.get(key) || 0) + (c.copies || 1));
    }
    return m;
  }, [cards]);
  const ownedAnimals = useMemo(() => new Set(cards.map((c) => c.source_catalog_id).filter(Boolean)).size, [cards]);
  const ownedFusions = useMemo(() => new Set(cards
    .filter((card) => card.category === 'Fusion')
    .map((card) => (card as CardRecord & { discovery_identity?: string | null }).discovery_identity || card.id)).size, [cards]);
  const ownedFakimals = useMemo(() => new Set(cards
    .filter((card) => card.category === 'Fakimal')
    .map((card) => card.fakimal_catalog_id || (card as CardRecord & { discovery_identity?: string | null }).discovery_identity || card.id)).size, [cards]);
  const ownedCustom = useMemo(() => new Set(cards
    .filter((card) => card.is_custom_card && card.source_catalog_id)
    .map((card) => card.source_catalog_id!)).size, [cards]);
  const ownedCardsByIdentity = useMemo(() => {
    const byIdentity = new Map<string, CardRecord>();
    const remember = (identity: string | null | undefined, card: CardRecord) => {
      if (!identity) return;
      const current = byIdentity.get(identity);
      if (!current || (!Object.keys(current.cosmetics ?? {}).length && Object.keys(card.cosmetics ?? {}).length)) {
        byIdentity.set(identity, card);
      }
    };
    for (const card of cards) {
      remember(card.source_catalog_id, card);
      remember(card.discovery_identity, card);
      remember(card.fakimal_catalog_id, card);
    }
    return byIdentity;
  }, [cards]);

  const onSearch = (v: string) => {
    setInput(v);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { setSearch(v); setPage(0); }, 300);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const load = useCallback(async (quiet = false) => {
    if (variantsView) return;
    const n = ++req.current;
    if (!quiet) setRows(null);
    setError('');
    try {
      const res = await bestiaryCatalog({ kind, search: search || undefined, element: element || undefined, rarity: rarity || undefined, page, pageSize: pageSize === 21 ? 20 : pageSize, sortBy });
      if (n !== req.current) return;
      setRows(res.entries); setTotal(res.total);
      if (!search && !element && !rarity) setCatalogTotal(res.total);
      if (kind === 'animal') {
        try {
          const identities = res.entries.map((entry) => entry.identity || `animal:${entry.id}`);
          const credits = await bestiaryArtCredits(identities);
          if (n === req.current) setArtCredits(credits);
        } catch {
          // Keep the catalog usable if the optional public attribution endpoint is not available yet.
          if (n === req.current) setArtCredits({});
        }
      } else setArtCredits({});
    } catch (e) { if (n === req.current) { setError(errText(e)); if (!quiet) setRows([]); } }
  }, [kind, search, element, rarity, page, pageSize, sortBy, variantsView]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(true); }, 30000);
    return () => { window.clearInterval(timer); };
  }, [load]);
  const loadRef = useRef(load); loadRef.current = load;
  useEffect(() => {
    const wake = () => { if (document.visibilityState === 'visible') void loadRef.current(true); };
    window.addEventListener('focus', wake); document.addEventListener('visibilitychange', wake);
    return () => { window.removeEventListener('focus', wake); document.removeEventListener('visibilitychange', wake); };
  }, []);

  const switchKind = (k: BestiaryKind) => { setVariantsView(false); if (k === kind) return; setInput(''); setSearch(''); setElement(''); setRarity(''); setKind(k); setPage(0); setRows(null); setCatalogTotal(0); };
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const filtered = Boolean(search || element || rarity);
  const fusion = kind === 'fusion';
  const custom = kind === 'custom';
  const fakimal = kind === 'fakimal';
  const ownedCount = fakimal ? ownedFakimals : fusion ? ownedFusions : custom ? ownedCustom : ownedAnimals;
  const catalogLabel = fakimal ? 'Fakimals collected' : fusion ? 'fusions collected' : custom ? 'custom cards discovered' : 'species discovered';
  const progressValue = variantsView
    ? variantSummary ? `${variantSummary.owned.toLocaleString()} / ${variantSummary.total.toLocaleString()}` : '… / …'
    : `${ownedCount.toLocaleString()} / ${catalogTotal.toLocaleString()}`;
  const progressLabel = variantsView ? 'variants collected' : catalogLabel;

  return <div className="page-wrap eco bestiary-page">
      <div className="page-heading"><div><div className="eyebrow">Field catalog · living, extinct and invented</div><h1>Bestiary</h1><p className="subhead">{fakimal ? 'Browse Fakimals in their own catalog section. Entries you own are marked.' : fusion ? 'The public fusion registry. Each recipe is one lineage, whatever its maker named it, and the first explorer to craft it keeps the credit for good. Crate rewards can include fusions only through the Fusion Crate.' : custom ? 'Public custom cards are included here alongside their creators’ shared entries.' : 'Every species a Wild Crate can turn up, including public custom cards. Entries you own are marked; the first explorer to obtain each Mythical is credited in the game.'}</p></div>
         <div className="eco-bstat" data-testid="text-discovered"><b>{progressValue}</b><span>{progressLabel}</span></div></div>
     <div className="bst-tabs" role="tablist" aria-label="Bestiary section" aria-orientation="horizontal">
       <button role="tab" aria-selected={kind === 'animal' && !variantsView} className={`bst-tab ${kind === 'animal' && !variantsView ? 'on' : ''}`} onClick={() => switchKind('animal')} data-testid="tab-bestiary-animals"><PawPrint size={15} />Animals</button>
      <button role="tab" aria-selected={fusion && !variantsView} className={`bst-tab ${fusion && !variantsView ? 'on' : ''}`} onClick={() => switchKind('fusion')} data-testid="tab-bestiary-fusions"><FlaskConical size={15} />Fusion registry</button>
       <button role="tab" aria-selected={custom && !variantsView} className={`bst-tab ${custom && !variantsView ? 'on' : ''}`} onClick={() => switchKind('custom')} data-testid="tab-bestiary-custom"><Sparkles size={15} />Custom cards</button>
        <button role="tab" aria-selected={fakimal && !variantsView} className={`bst-tab ${fakimal && !variantsView ? 'on' : ''}`} onClick={() => switchKind('fakimal')} data-testid="tab-bestiary-fakimals"><Sparkles size={15} />Fakimals</button>
      <button role="tab" aria-selected={variantsView} className={`bst-tab ${variantsView ? 'on' : ''}`} onClick={() => setVariantsView(true)} data-testid="tab-bestiary-variants"><Layers size={15} />Variants</button>
    </div>
    <div className="toolbar">
        <label style={{ position: 'relative', flex: '1 1 210px', maxWidth: 340 }}><Search size={16} style={{ position: 'absolute', left: 12, top: 13, color: '#758175' }} /><input className="input" style={{ paddingLeft: 37 }} value={input} onChange={(e) => onSearch(e.target.value)} placeholder={variantsView ? 'Search variant or creature names…' : fusion ? 'Search fusion lineages...' : fakimal ? 'Search Fakimals...' : custom ? 'Search public custom cards...' : 'Search species...'} aria-label={variantsView ? 'Search Bestiary variants' : 'Search bestiary'} data-testid="input-bestiary-search" /></label>
      {!variantsView && <select className="select" style={{ width: 'auto' }} value={element} onChange={(e) => { setElement(e.target.value as ElementType | ''); setPage(0); }} aria-label="Filter by element" data-testid="select-bestiary-element"><option value="">All elements</option>{(['Air', 'Water', 'Earth'] as const).map((v) => <option key={v} value={v}>{v}</option>)}</select>}
      {!variantsView && <select className="select" style={{ width: 'auto' }} value={rarity} onChange={(e) => { setRarity(e.target.value as Rarity | ''); setPage(0); }} aria-label="Filter by rarity" data-testid="select-bestiary-rarity"><option value="">All rarities</option>{RARITIES.map((r) => <option key={r} value={r}>{RARITY_LABEL[r]}</option>)}</select>}
       {!variantsView && <select className="select" style={{ width: 'auto' }} value={sortBy} onChange={(e) => { setSortBy(e.target.value as 'catalog' | 'newest'); setPage(0); }} aria-label="Sort Bestiary cards" data-testid="select-bestiary-sort"><option value="catalog">Name A–Z</option><option value="newest">New cards</option></select>}
      <CardEffectsToggle />
      <CardPageSizeSelect value={pageSize} onChange={(size) => { setPageSize(size); setPage(0); }} testId="select-bestiary-page-size-top" />
      {filtered && <button className="btn ghost" onClick={() => { window.clearTimeout(timer.current); setInput(''); setSearch(''); setElement(''); setRarity(''); setPage(0); }} data-testid="button-clear-filters">Clear</button>}
    </div>
      {variantsView ? <BestiaryVariants search={search} cards={cards} pageSize={pageSize} onPageSizeChange={(size) => { setPageSize(size); setPage(0); }} onSummary={setVariantSummary} /> : <>
    {error && rows && rows.length > 0 && <div className="notice error" role="alert">Refresh failed: {error}</div>}
    {error && (!rows || !rows.length) ? <div className="notice error" role="alert" data-testid="error-bestiary"><strong>Bestiary unavailable</strong><br />{error}<div style={{ marginTop: 10 }}><button className="btn secondary" onClick={() => void load()} data-testid="button-retry-bestiary"><RefreshCw size={15} /> Retry</button></div></div>
      : rows === null ? <div className="card-grid">{Array.from({ length: 8 }, (_, i) => <div className="loading-shimmer" key={i} />)}</div>
      : rows.length ? <div className="card-grid">{rows.map((a) => {
         const n = owned.get(a.id) || 0;
         const ownedCard = ownedCardsByIdentity.get(a.id) ?? ownedCardsByIdentity.get(a.identity || `animal:${a.id}`);
              const cardItem = { ...a, image_path: null, is_custom_card: custom, cosmetics: ownedCard?.cosmetics };
               const status = fusion ? (n ? <span className="eco-owned">In your collection</span> : <span className="eco-unseen">Registered lineage</span>) : n ? <span className="eco-owned">Owned x{n}</span> : <span className="eco-unseen">{custom ? 'Public custom card' : fakimal ? 'Undiscovered Fakimal' : 'Undiscovered'}</span>;
              const credits = <Credits entry={a} artCredit={artCredits[a.identity || `animal:${a.id}`]} />;
              const specimen = <SpecimenCard item={cardItem} dim={!fusion && !n} naturalArtwork effectQuality="full" testId={`card-${fusion ? 'fusion' : custom ? 'custom' : fakimal ? 'fakimal' : 'catalog'}-${a.id}`} status={status} credits={credits} />;
              if (!custom) return specimen;
              return <RewardCardPreview
                key={a.id}
                item={cardItem}
                afterPreview={ownedCard?.is_custom_card
                  ? <>
                      <CustomCardVisibilityControl cardId={ownedCard.id} onChanged={() => setCustomVisibilityChanged(true)} />
                      <CustomCardComplexAbilityControl cardId={ownedCard.id} onChanged={() => setCustomVisibilityChanged(true)} />
                    </>
                  : undefined}
                onDialogOpenChange={(open) => {
                  if (!open && customVisibilityChanged) {
                    setCustomVisibilityChanged(false);
                    void load(true);
                  }
                }}
                testId={`button-bestiary-custom-preview-${a.id}`}
              >
                {specimen}
              </RewardCardPreview>;
      })}</div>
      : <div className="empty-state"><div className="empty-mark">{fusion ? <Sparkles size={23} /> : <BookOpen size={23} />}</div>
          <h3>{filtered ? 'Nothing matches' : fakimal ? 'No Fakimals yet' : fusion ? 'The registry is empty' : custom ? 'No public custom cards yet' : 'No species yet'}</h3>
          <p>{filtered ? 'Try another name, element or rarity.' : fakimal ? 'No Fakimals are available in the catalog right now.' : fusion ? 'No one has registered a fusion recipe yet. Craft one first and the credit is yours.' : custom ? 'Players’ shared custom cards will appear here.' : 'The creature catalog is temporarily unavailable.'}</p>
        {fusion && !filtered && <Link href="/fusion" className="btn" data-testid="link-bestiary-fusion">Open the Fusion lab</Link>}</div>}
    <div className="eco-pager">
      <button className="btn secondary" disabled={page === 0 || rows === null} onClick={() => setPage(page - 1)} data-testid="button-prev-page"><ArrowLeft size={14} /> Prev</button>
       <span className="row-sub" data-testid="text-page">Page {page + 1} of {pages} · {total.toLocaleString()} {fusion ? 'lineages' : custom ? 'custom cards' : 'species'}</span>
      <CardPageSizeSelect value={pageSize} onChange={(size) => { setPageSize(size); setPage(0); }} testId="select-bestiary-page-size-bottom" />
      <button className="btn secondary" disabled={page + 1 >= pages || rows === null} onClick={() => setPage(page + 1)} data-testid="button-next-page">Next <ArrowRight size={14} /></button>
    </div></>}
      <div className="notice" style={{ marginTop: 18 }}>{fakimal ? <>Fakimals are a separate card type from Animals and Fusions. <Link href="/shop" className="text-link" data-testid="link-bestiary-fakimal-shop"><Gift size={13} /> Visit the shop</Link> to look for Fakimal packs.</> : fusion ? <>Same ingredients make the same lineage, in any order. Crate-pulled fusions come only from the Fusion Crate. <Link href="/shop" className="text-link" data-testid="link-bestiary-fusion-crate"><Gift size={13} /> Visit the shop</Link> or <Link href="/fusion" className="text-link" data-testid="link-bestiary-lab"><FlaskConical size={13} /> try a new recipe</Link>.</> : <>Want a new entry? <Link href="/shop" className="text-link" data-testid="link-bestiary-shop"><Gift size={13} /> Open a Wild Crate</Link> with coins you have earned.</>}<div className="row-sub" style={{ marginTop: 6 }}>Original placeholder illustrations; shared art when available.</div></div>
  </div>;
}
