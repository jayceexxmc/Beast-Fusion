import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { useForm, useWatch } from 'react-hook-form';
import { ArrowLeft, ArrowLeftRight, Check, ChevronDown, Eye, HandCoins, Layers3, LoaderCircle, Package, Plus, RefreshCw, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { ShopNavigation } from '@/components/shop-navigation';
import { PlayerAvatar, usePlayerAvatars } from '@/components/player-avatar';
import { ResourceItemArt } from '@/components/resource-item-art';
import { packDisplayName } from '@/lib/trading-market-pack-labels';
import { tradingMarketVariantArtworkPath } from '@/lib/trading-market-art';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { cardImageUrl } from '@/lib/beast-db';
import { CardArtworkMedia } from '@/components/card-artwork-media';
import { SpecimenCard, type SpecimenLike } from '@/components/specimen-card';
import { BfaGradeSeal, type BfaGradeCardSnapshot } from '@/components/bfa-grade-seal';
import { CardArtReportButton } from '@/components/card-art-report-button';
import {
  emptyTradeBundle,
  loadTradeCardAppearance,
  loadTradeTrophyArtwork,
  loadTradingMarket,
  runTradingMarketAction,
  type TradeBundle,
  type TradeInventory,
  type TradeListing,
  type TradeMarketState,
  type TradeOffer,
  type TradeOwnListing,
} from '@/lib/trading-market-db';
import './trading-market.css';
import { TrophyArt, TrophyTradePicker, type Trophy } from '@/components/trophies-ui';
import coinsArt from '@/assets/coin-stack.webp';
import fusionCellArt from '@/assets/fusion-cell.webp';
import coinShieldArt from '@/assets/coin-shield.webp';

type ComposerProps = {
  inventory: TradeInventory;
  value: TradeBundle;
  onChange: (bundle: TradeBundle) => void;
  label: string;
};

const emptyState = (error = '') => ({ state: null as TradeMarketState | null, loading: true, error });
const formatDate = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const TRADE_PAGE_SIZE = 10;
type TradeCurrencyKey = 'coins' | 'cells' | 'pet_pills' | 'coin_shields' | 'variant_tokens';
type TradeResourceKind = Exclude<TradeCurrencyKey, 'variant_tokens'>;

function TradeResourceIcon({ kind, size = 24 }: { kind: TradeCurrencyKey; size?: number }) {
  const image = kind === 'coins' ? coinsArt : kind === 'cells' ? fusionCellArt : kind === 'coin_shields' ? coinShieldArt : null;
  if (image) return <img className="tm-resource-image" src={image} alt="" aria-hidden="true" style={{ width: size, height: size }} />;
  return <ResourceItemArt kind={kind === 'pet_pills' ? 'pet-pill' : 'variant-token'} size={size} />;
}

function tradeResourceLabel(kind: TradeResourceKind, quantity: number) {
  if (kind === 'coins') return quantity === 1 ? 'coin' : 'coins';
  if (kind === 'cells') return quantity === 1 ? 'Fusion Cell' : 'Fusion Cells';
  if (kind === 'pet_pills') return quantity === 1 ? 'Pet Pill' : 'Pet Pills';
  return quantity === 1 ? 'Coin Shield' : 'Coin Shields';
}

function TradePagination({ total, page, onPageChange, label }: {
  total: number; page: number; onPageChange: (page: number) => void; label: string;
}) {
  const pageCount = Math.max(1, Math.ceil(total / TRADE_PAGE_SIZE));
  if (total <= TRADE_PAGE_SIZE) return null;
  return <nav className="tm-pagination" aria-label={label}>
    <button type="button" className="btn secondary" onClick={() => onPageChange(Math.max(0, page - 1))}
      disabled={page <= 0} aria-label={`Previous ${label.toLowerCase()} page`}>Previous</button>
    <span aria-live="polite">Showing {page * TRADE_PAGE_SIZE + 1}–{Math.min((page + 1) * TRADE_PAGE_SIZE, total)} of {total} · Page {page + 1} of {pageCount}</span>
    <button type="button" className="btn secondary" onClick={() => onPageChange(Math.min(pageCount - 1, page + 1))}
      disabled={page >= pageCount - 1} aria-label={`Next ${label.toLowerCase()} page`}>Next</button>
  </nav>;
}

function BundleDisclosure({ title, description, selectedCount, testId, children }: {
  title: string; description: string; selectedCount: number; testId: string; children: ReactNode;
}) {
  return <details className="tm-pick-section" data-testid={testId}>
    <summary className="tm-pick-summary">
      <span className="tm-pick-heading"><b>{title}</b><small>{description}</small></span>
      <span className={`tm-selected-count ${selectedCount ? 'has-selection' : ''}`}>
        {selectedCount ? `${selectedCount} selected` : 'Add items'}
      </span>
      <ChevronDown className="tm-pick-chevron" size={15} aria-hidden="true" />
    </summary>
    <div className="tm-pick-body">{children}</div>
  </details>;
}

function VariantArtPreview({ variant }: { variant: TradeInventory['variants'][number] }) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setUrl(null);
    setFailed(false);
    const artworkPath = tradingMarketVariantArtworkPath(variant.image_path);
    if (!artworkPath) {
      setLoading(false);
      return () => { live = false; };
    }
    setLoading(true);
    cardImageUrl(artworkPath)
      .then(value => { if (live) setUrl(value); })
      .catch(() => { if (live) setFailed(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [variant.image_path]);

  return <div className="tm-variant-preview" data-testid={`variant-preview-${variant.id}`}>
    <div className="tm-variant-preview-art">
      {url && !failed
        ? <CardArtworkMedia src={url} path={variant.image_path} alt={`${variant.label} card artwork`} onError={() => { setUrl(null); setFailed(true); }} />
        : <div className="tm-variant-preview-placeholder">{loading ? 'Loading artwork…' : failed ? 'Artwork could not be loaded.' : 'No artwork saved for this variant.'}</div>}
    </div>
    <div className="tm-variant-preview-copy"><b>{variant.label}</b><span>{variant.parent_name || 'Standalone variant'} · Variant card</span></div>
  </div>;
}

type TradePreviewCard = Pick<TradeInventory['cards'][number], 'id' | 'name' | 'rarity' | 'category'> &
  Partial<Pick<TradeInventory['cards'][number], 'element' | 'power' | 'cosmetics'>> & { grade?: number };

function applyTradeCosmeticSnapshot(card: TradePreviewCard, appearance: SpecimenLike): SpecimenLike {
  return card.cosmetics === undefined ? appearance : { ...appearance, cosmetics: card.cosmetics };
}

function TradeCardArtPreview({ card, testId }: {
  card: TradePreviewCard;
  testId?: string;
}) {
  const fallback = useMemo<SpecimenLike>(() => ({
    id: card.id,
    name: card.name,
    category: card.category,
    rarity: card.rarity,
    element: card.element ?? 'Earth',
    power: card.power ?? 0,
  }), [card.id, card.name, card.category, card.rarity, card.element, card.power]);
  const [appearance, setAppearance] = useState<SpecimenLike>(fallback);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [artworkFailed, setArtworkFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const retryAttempted = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refreshAppearance = useCallback(async () => {
    setRetrying(true);
    setFailed(false);
    setArtworkFailed(false);
    try {
      const value = await loadTradeCardAppearance(card.id, true);
      if (mounted.current) {
        setAppearance(applyTradeCosmeticSnapshot(card, value.card));
        setUrl(value.imageUrl);
      }
    } catch {
      if (mounted.current) {
        setFailed(true);
        setArtworkFailed(true);
      }
    } finally {
      if (mounted.current) setRetrying(false);
    }
  }, [card]);

  const handleImageError = useCallback(() => {
    if (retryAttempted.current) {
      setArtworkFailed(true);
      return;
    }
    retryAttempted.current = true;
    void refreshAppearance();
  }, [refreshAppearance]);

  useEffect(() => {
    let live = true;
    setAppearance(fallback);
    setUrl(null);
    setFailed(false);
    setArtworkFailed(false);
    retryAttempted.current = false;
    setLoading(true);
    loadTradeCardAppearance(card.id)
      .then(value => { if (live) { setAppearance(applyTradeCosmeticSnapshot(card, value.card)); setUrl(value.imageUrl); } })
      .catch(() => { if (live) setFailed(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [card, fallback]);

  return <div className="tm-card-full-preview" data-testid={testId ?? `trade-card-preview-${card.id}`}>
    {(loading || retrying) && <div className="tm-preview-feedback" role="status">
      {retrying ? 'Refreshing card artwork…' : 'Loading full card…'}
    </div>}
    {(failed || artworkFailed) && <div className="tm-preview-feedback is-error" role="status">
      {retrying ? 'Refreshing card preview…' : 'Card artwork did not load. The card remains available; you can retry the preview.'}
    </div>}
    {card.grade != null
      ? <BfaGradeSeal
          card={appearance as BfaGradeCardSnapshot}
          grade={card.grade}
          imageUrl={url}
          onImageError={handleImageError}
          testId={`market-card-specimen-${card.id}`}
        />
      : <SpecimenCard item={appearance} imageUrl={url} artFit="cover"
          details={<div className="specimen-detail">{appearance.category}{(appearance.copies ?? 0) > 1 ? ` ×${appearance.copies}` : ''}</div>}
          eagerArtwork onImageError={handleImageError}
          testId={`market-card-specimen-${card.id}`} />}
    <CardArtReportButton
      card={appearance}
      testId={`button-report-card-art-trading-${card.grade != null ? 'graded-' : ''}${card.id}`}
    />
    {!!Object.keys(appearance.cosmetics ?? {}).length && <div className="tm-preview-feedback">
      Equipped cosmetics transfer with this card when the trade is claimed.
    </div>}
    {(failed || artworkFailed) && <button type="button" className="btn secondary tm-preview-retry"
      onClick={() => { retryAttempted.current = false; void refreshAppearance(); }} disabled={retrying}>
      {retrying ? 'Retrying…' : 'Retry preview'}
    </button>}
  </div>;
}

function TradeTrophyPreviewUnit({ id, name, imagePath, quantity, finish, testId }: {
  id: string;
  name: string;
  imagePath: string | null;
  quantity: number;
  finish: 'standard' | 'invaluable' | 'monochrome';
  testId: string;
}) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setImageUrl(null);
    setFailed(false);
    if (!imagePath) {
      setLoading(false);
      return () => { live = false; };
    }
    setLoading(true);
    void loadTradeTrophyArtwork(imagePath)
      .then(url => { if (live) { setImageUrl(url); setFailed(!url); } })
      .catch(() => { if (live) setFailed(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [imagePath]);

  const decoratedName = finish === 'standard' ? name : `${finish === 'invaluable' ? 'Invaluable' : 'Monochrome'} ${name}`;
  const trophy: Trophy = {
    id,
    name,
    image_path: imageUrl && !failed ? imagePath ?? '' : '',
    image_url: imageUrl && !failed ? imageUrl : undefined,
    active: true,
    created_at: '',
  };

  return <div className="tm-bundle-trophy" data-testid={testId}>
    <TrophyArt trophy={trophy} className="tm-bundle-trophy-art"
      invaluable={finish === 'invaluable'} monochrome={finish === 'monochrome'}
      onImageError={() => { setImageUrl(null); setFailed(true); }} />
    <span><b>{quantity} × {decoratedName}</b><small>{loading ? 'Loading trophy artwork…' : failed ? 'Artwork unavailable' : 'Trophy'}</small></span>
  </div>;
}

function TradeTrophyBundlePreview({ item, inventory, testId }: {
  item: NonNullable<TradeBundle['trophies']>[number];
  inventory: TradeInventory;
  testId: string;
}) {
  const ownedTrophy = inventory.trophies.find(trophy => trophy.id === item.id);
  const name = item.name ?? ownedTrophy?.name ?? 'Trophy';
  const imagePath = item.image_path ?? ownedTrophy?.image_path ?? null;
  const invaluable = Math.max(0, item.invaluable_quantity ?? 0);
  const monochrome = Math.max(0, item.monochrome_quantity ?? 0);
  const standard = Math.max(0, item.quantity - invaluable - monochrome);
  return <div className="tm-bundle-trophy-group">
    {standard > 0 && <TradeTrophyPreviewUnit id={item.id} name={name} imagePath={imagePath}
      quantity={standard} finish="standard" testId={`${testId}-standard`} />}
    {invaluable > 0 && <TradeTrophyPreviewUnit id={item.id} name={name} imagePath={imagePath}
      quantity={invaluable} finish="invaluable" testId={`${testId}-invaluable`} />}
    {monochrome > 0 && <TradeTrophyPreviewUnit id={item.id} name={name} imagePath={imagePath}
      quantity={monochrome} finish="monochrome" testId={`${testId}-monochrome`} />}
  </div>;
}

function BundleComposer({ inventory, value, onChange, label }: ComposerProps) {
  const [cardSearch, setCardSearch] = useState('');
  const [cardRarity, setCardRarity] = useState('all');
  const [cardFusionArt, setCardFusionArt] = useState<'all' | 'uploaded' | 'generated' | 'other'>('all');
  const [cardOrder, setCardOrder] = useState<'asc' | 'desc'>('asc');
  const [cardPage, setCardPage] = useState(0);
  const [variantSearch, setVariantSearch] = useState('');
  const [variantOrder, setVariantOrder] = useState<'asc' | 'desc'>('asc');
  const [previewCardId, setPreviewCardId] = useState<string | null>(null);
  const [previewVariantId, setPreviewVariantId] = useState<string | null>(null);
  const rarities = useMemo(() => [...new Set(inventory.cards.map(card => card.rarity).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b)), [inventory.cards]);
  const visibleCards = useMemo(() => inventory.cards
    .filter(card => cardRarity === 'all' || card.rarity.toLocaleLowerCase() === cardRarity.toLocaleLowerCase())
    .filter(card => cardFusionArt === 'all' || (card.category === 'Fusion' && card.fusion_art_source === cardFusionArt))
    .filter(card => !cardSearch.trim() || card.name.toLocaleLowerCase().includes(cardSearch.trim().toLocaleLowerCase()))
    .sort((a, b) => (cardOrder === 'asc' ? 1 : -1) * a.name.localeCompare(b.name)), [inventory.cards, cardRarity, cardFusionArt, cardSearch, cardOrder]);
  const cardPageCount = Math.max(1, Math.ceil(visibleCards.length / TRADE_PAGE_SIZE));
  const safeCardPage = Math.min(cardPage, cardPageCount - 1);
  const pagedCards = visibleCards.slice(safeCardPage * TRADE_PAGE_SIZE, (safeCardPage + 1) * TRADE_PAGE_SIZE);
  const visibleVariants = useMemo(() => inventory.variants
    .filter(item => !variantSearch.trim() || `${item.label} ${item.parent_name ?? ''}`.toLocaleLowerCase().includes(variantSearch.trim().toLocaleLowerCase()))
    .sort((a, b) => (variantOrder === 'asc' ? 1 : -1) * a.label.localeCompare(b.label)), [inventory.variants, variantSearch, variantOrder]);
  const availableVouchers = inventory.vouchers.filter(item => item.status === 'available');
  const availableVoucherIds = new Set(availableVouchers.map(item => item.id));
  const selectedVoucherIds = value.vouchers
    .map(item => typeof item === 'string' ? item : item.id)
    .filter(id => availableVoucherIds.has(id));
  const patch = (key: TradeCurrencyKey, amount: number) =>
    onChange({ ...value, [key]: Math.max(0, amount) });
  const patchCard = (id: string, quantity: number) => {
    const cards = value.cards.filter(item => item.id !== id);
    if (quantity > 0) cards.push({ id, quantity });
    onChange({ ...value, cards });
  };
  const patchGradedCard = (id: string, included: boolean) => {
    const gradedCards = (value.graded_cards ?? []).filter(item => item.id !== id);
    if (included) {
      const card = (inventory.graded_cards ?? []).find(item => item.id === id);
      if (card) gradedCards.push({ ...card, quantity: 1 });
    }
    onChange({ ...value, graded_cards: gradedCards });
  };
  const patchCrate = (key: string, quantity: number) => {
    const crates = value.crates.filter(item => item.key !== key);
    if (quantity > 0) crates.push({ key, quantity });
    onChange({ ...value, crates });
  };
  const patchVariantQuantity = (id: string, quantity: number) => {
    const variants = value.variants.filter(item => (typeof item === 'string' ? item : item.id) !== id);
    if (quantity > 0) {
      const variant = inventory.variants.find(item => item.id === id);
      variants.push({
        id,
        quantity,
        label: variant?.label ?? 'Variant',
        ...(variant?.parent_name ? { parent_name: variant.parent_name } : {}),
      });
    }
    onChange({ ...value, variants });
  };
  const patchVoucherQuantity = (quantity: number) => {
    const nextIds = selectedVoucherIds.slice(0, quantity);
    for (const voucher of availableVouchers) {
      if (nextIds.length >= quantity) break;
      if (!nextIds.includes(voucher.id)) nextIds.push(voucher.id);
    }
    onChange({ ...value, vouchers: nextIds });
  };
  const toggleId = (key: 'variants', id: string) => {
    const current = value[key];
    onChange({ ...value, [key]: current.includes(id) ? current.filter(item => item !== id) : [...current, id] });
  };
  const quantityInput = (current: number, max: number, change: (next: number) => void, testId: string, disabled = false) => (
    <input aria-label={`Quantity, maximum ${max}`} data-testid={testId} type="number" min={0} max={max}
      value={current || ''} placeholder="0" disabled={disabled}
      onChange={event => change(Math.min(max, Math.max(0, Number(event.target.value) || 0)))} />
  );
  return <div className="tm-composer" aria-label={label}>
    <div className="tm-currency-grid">
      {([
        { key: 'coins', title: 'Coins', available: inventory.coins, limit: 1_000_000 },
        { key: 'cells', title: 'Fusion Cells', available: inventory.cells, limit: 100_000 },
        { key: 'pet_pills', title: 'Pet Pills', available: inventory.pet_pills, limit: 100_000 },
        { key: 'coin_shields', title: 'Coin Shields', available: inventory.coin_shields, limit: 100_000 },
        { key: 'variant_tokens', title: 'Variant tokens', available: inventory.variant_tokens, limit: 100_000 },
      ] as const).map(({ key, title, available, limit }) => {
        const max = Math.min(available, limit);
        return <label className="tm-currency" key={key}>
          <span><TradeResourceIcon kind={key} size={25} /><span>{title}<small>Available {available.toLocaleString()}{available > limit ? ` · ${limit.toLocaleString()} max per offer` : ''}</small></span></span>
          {quantityInput(value[key], max, next => patch(key, next), `input-bundle-${key}`)}
        </label>;
      })}
    </div>
    {inventory.cards.length > 0 && <BundleDisclosure title="Creatures" description={`${visibleCards.length} available · protected copy excluded`}
      selectedCount={value.cards.reduce((total, item) => total + item.quantity, 0)} testId="trade-creature-picker">
      <div className="tm-picker-controls">
        <label className="tm-search-control"><Search size={15} aria-hidden="true" /><input type="search" value={cardSearch}
          onChange={event => { setCardSearch(event.target.value); setCardPage(0); }} placeholder="Search your cards" aria-label="Search cards by name" /></label>
        <label className="tm-select-control"><span>Rarity</span><select value={cardRarity} onChange={event => { setCardRarity(event.target.value); setCardPage(0); }} aria-label="Filter cards by rarity">
          <option value="all">All rarities</option>{rarities.map(rarity => <option key={rarity} value={rarity}>{rarity}</option>)}
        </select></label>
        <label className="tm-select-control"><span>Fusion art</span><select value={cardFusionArt} onChange={event => { setCardFusionArt(event.target.value as typeof cardFusionArt); setCardPage(0); }} aria-label="Filter cards by fusion art source" data-testid="select-trade-fusion-art-filter">
          <option value="all">All fusion art</option><option value="uploaded">Uploaded art</option><option value="generated">Generated art</option><option value="other">Other / older art</option>
        </select></label>
        <label className="tm-select-control"><span>Alphabetical</span><select value={cardOrder} onChange={event => { setCardOrder(event.target.value as 'asc' | 'desc'); setCardPage(0); }} aria-label="Sort cards alphabetically">
          <option value="asc">A to Z</option><option value="desc">Z to A</option>
        </select></label>
      </div>
      <TradePagination total={visibleCards.length} page={safeCardPage} onPageChange={setCardPage} label="Card selection" />
      <div className="tm-pick-list tm-card-picker-list" data-testid="trade-card-list">{pagedCards.map(card => {
        const selected = value.cards.find(item => item.id === card.id)?.quantity ?? 0;
        const previewOpen = previewCardId === card.id;
        return <div className={`tm-pick-row tm-card-pick-row ${selected > 0 ? 'selected' : ''}`} key={card.id}>
          <span><b>{card.name}</b><small>{card.rarity} · {card.element} · Power {card.power} · {card.category}</small><small data-testid={`text-trade-card-owned-${card.id}`}>You own {card.quantity + 1} ungraded copies · {card.quantity} available to trade</small></span>
          <button className="tm-variant-preview-button tm-card-preview-button" type="button" aria-expanded={previewOpen}
            onClick={() => setPreviewCardId(previewOpen ? null : card.id)} aria-label={`${previewOpen ? 'Hide' : 'Preview'} ${card.name} card`}
            data-testid={`button-preview-trade-card-${card.id}`}><Eye size={14} />{previewOpen ? 'Hide card' : 'Preview full card'}</button>
          {quantityInput(selected, card.quantity, next => patchCard(card.id, next), `input-bundle-card-${card.id}`)}
          {previewOpen && <TradeCardArtPreview card={card} />}
        </div>;
      })}{visibleCards.length === 0 && <div className="tm-picker-empty">No cards match those filters.</div>}</div>
    </BundleDisclosure>}
    {!!inventory.graded_cards?.length && <BundleDisclosure title="Graded cards" description="Each graded copy can trade, even if it’s your only one"
      selectedCount={(value.graded_cards ?? []).length} testId="trade-graded-card-picker">
      <div className="tm-graded-card-list">{inventory.graded_cards.map(item => {
        const selected = (value.graded_cards ?? []).some(value => value.id === item.id);
        const selectionLimitReached = !selected && (value.graded_cards ?? []).length >= 30;
        const previewKey = `graded:${item.id}`;
        const previewOpen = previewCardId === previewKey;
        const preview: TradePreviewCard = {
          id: item.card_id,
          name: item.name,
          rarity: item.rarity,
          category: item.category,
          element: item.element,
          power: item.power,
          grade: item.grade,
        };
        return <div className={`tm-graded-card-row ${selected ? 'selected' : ''}`} key={item.id}>
          <label><input type="checkbox" checked={selected} disabled={selectionLimitReached} onChange={event => patchGradedCard(item.id, event.target.checked)} />
            <span><b>{item.name}</b><small>BFA Grade {item.grade}/10 · one graded copy</small></span>
          </label>
          <button className="tm-variant-preview-button" type="button" aria-expanded={previewOpen}
            onClick={() => setPreviewCardId(previewOpen ? null : previewKey)}
            aria-label={`${previewOpen ? 'Hide' : 'Preview'} ${item.name}, BFA Grade ${item.grade}`}>
            <Eye size={14} />{previewOpen ? 'Hide card' : 'Preview full card'}
          </button>
          {previewOpen && <TradeCardArtPreview card={preview} testId={`trade-graded-card-preview-${item.id}`} />}
        </div>;
      })}</div>
    </BundleDisclosure>}
    {inventory.trophies.length > 0 && <BundleDisclosure title="Trophy copies" description={`${inventory.trophies.length} types available`}
      selectedCount={(value.trophies ?? []).reduce((total, item) => total + item.quantity, 0)} testId="trade-trophy-picker">
      <TrophyTradePicker trophies={inventory.trophies} resolveArtwork={loadTradeTrophyArtwork}
        selected={value.trophies ?? []} onChange={trophies => onChange({ ...value, trophies })} />
    </BundleDisclosure>}
    {inventory.variants.length > 0 && <BundleDisclosure title="Variants" description={`${visibleVariants.length} available`}
      selectedCount={value.variants.reduce((total, item) => total + (typeof item === 'string' ? 1 : item.quantity ?? 1), 0)} testId="trade-variant-picker">
      <div className="tm-picker-controls tm-variant-controls">
        <label className="tm-search-control"><Search size={15} aria-hidden="true" /><input type="search" value={variantSearch}
          onChange={event => setVariantSearch(event.target.value)} placeholder="Search variants" aria-label="Search variants by name" /></label>
        <label className="tm-select-control"><span>Alphabetical</span><select value={variantOrder} onChange={event => setVariantOrder(event.target.value as 'asc' | 'desc')} aria-label="Sort variants alphabetically">
          <option value="asc">A to Z</option><option value="desc">Z to A</option>
        </select></label>
      </div>
      <div className="tm-variant-list" data-testid="trade-variant-list">{visibleVariants.map(item => {
        const selection = value.variants.find(value => (typeof value === 'string' ? value : value.id) === item.id);
        const selected = selection ? (typeof selection === 'string' ? 1 : selection.quantity ?? 1) : 0;
        const tradeableQuantity = item.tradeable_quantity ?? Math.max(0, (item.quantity ?? 1) - 1);
        const previewOpen = previewVariantId === item.id;
        return <div className={`tm-variant-row ${selected ? 'selected' : ''}`} key={item.id}>
          <div className="tm-variant-choice">
            <span><b>{item.label}</b><small>{item.parent_name || 'Standalone variant'} · {item.quantity ?? 1} owned · {tradeableQuantity} duplicate{tradeableQuantity === 1 ? '' : 's'} available to trade</small></span>
          </div>
          {quantityInput(selected, tradeableQuantity, next => patchVariantQuantity(item.id, next), `input-bundle-variant-${item.id}`)}
          <button className="tm-variant-preview-button" type="button" aria-expanded={previewOpen}
            onClick={() => setPreviewVariantId(previewOpen ? null : item.id)} aria-label={`${previewOpen ? 'Hide' : 'Preview'} ${item.label} card`}
            data-testid={`button-preview-variant-${item.id}`}><Eye size={14} />{previewOpen ? 'Hide preview' : 'Preview card'}</button>
          {previewOpen && <VariantArtPreview variant={item} />}
        </div>;
      })}{visibleVariants.length === 0 && <div className="tm-picker-empty">No variants match that search.</div>}</div>
    </BundleDisclosure>}
    {inventory.crates.length > 0 && <BundleDisclosure title="Packs"
      description={`${inventory.crates.reduce((total, item) => total + Math.max(0, item.quantity), 0).toLocaleString()} available to list`}
      selectedCount={value.crates.reduce((total, item) => total + item.quantity, 0)} testId="trade-pack-picker">
      <div className="tm-pick-list">{inventory.crates.map(item => {
        const available = Math.max(0, item.quantity);
        const selected = value.crates.find(crate => crate.key === item.key)?.quantity ?? 0;
        return <label className={`tm-pick-row tm-pack-row ${available === 0 ? 'tm-pack-row-unavailable' : ''}`} key={item.key}
          data-testid={`trade-pack-row-${item.key}`}>
          <span><b>{packDisplayName(item.name)}</b><small>{available.toLocaleString()} available to list</small></span>
          {quantityInput(selected, available, next => patchCrate(item.key, next), `input-bundle-crate-${item.key}`, available === 0)}
        </label>;
      })}</div>
    </BundleDisclosure>}
    {availableVouchers.length > 0 && <BundleDisclosure title="Custom Card Vouchers" description={`${availableVouchers.length} available`}
      selectedCount={selectedVoucherIds.length} testId="trade-voucher-picker">
      <div className="tm-token-list">
        <label className="tm-pick-row"><span><b>Custom Card Voucher</b><small>Unused vouchers can be traded</small></span>
          {quantityInput(selectedVoucherIds.length, availableVouchers.length, patchVoucherQuantity, 'input-bundle-vouchers')}
        </label>
      </div>
    </BundleDisclosure>}
    <div className="tm-escrow-note"><ShieldCheck size={16} /> Items stay in escrow until claimed or returned. One ungraded copy stays protected; graded cards trade individually. Cosmetics move with the card.</div>
  </div>;
}

function BundleSummary({ bundle, inventory, testId }: { bundle: TradeBundle; inventory: TradeInventory; testId: string }) {
  const [previewCardId, setPreviewCardId] = useState<string | null>(null);
  const summary = useMemo(() => {
    const pieces: string[] = [];
    if (bundle.variant_tokens) pieces.push(`${bundle.variant_tokens.toLocaleString()} variant tokens`);
    bundle.variants.forEach(value => {
      if (typeof value !== 'string') pieces.push(`${value.quantity ?? 1} × ${value.label ?? 'Variant'}${value.parent_name ? ` · ${value.parent_name}` : ''}`);
      else pieces.push(inventory.variants.find(item => item.id === value)?.label ?? 'Variant');
    });
    bundle.crates.forEach(item => pieces.push(`${item.quantity} × ${packDisplayName(item.name ?? inventory.crates.find(pack => pack.key === item.key)?.name ?? 'Pack')}`));
    if (bundle.vouchers.length) pieces.push(`Custom Card Voucher ×${bundle.vouchers.length}`);
    const resources: { kind: TradeResourceKind; quantity: number }[] = [];
    if (bundle.coins) resources.push({ kind: 'coins', quantity: bundle.coins });
    if (bundle.cells) resources.push({ kind: 'cells', quantity: bundle.cells });
    if (bundle.pet_pills) resources.push({ kind: 'pet_pills', quantity: bundle.pet_pills });
    if (bundle.coin_shields) resources.push({ kind: 'coin_shields', quantity: bundle.coin_shields });
    return { resources, pieces };
  }, [bundle, inventory]);
  return <div className="tm-bundle-summary" data-testid={testId}>
    {summary.resources.map(({ kind, quantity }) => <span className="tm-resource-summary" key={kind}>
      <TradeResourceIcon kind={kind} size={25} /><b>{quantity.toLocaleString()} {tradeResourceLabel(kind, quantity)}</b>
    </span>)}
    {summary.pieces.map((name, index) => <span key={`${name}-${index}`}>{name}</span>)}
    {(bundle.trophies ?? []).map(item => <TradeTrophyBundlePreview key={item.id} item={item} inventory={inventory}
      testId={`trade-trophy-preview-${testId}-${item.id}`} />)}
    {bundle.cards.map(item => {
      const ownedCard = inventory.cards.find(card => card.id === item.id);
      const name = item.name ?? ownedCard?.name ?? 'Creature';
      const previewOpen = previewCardId === item.id;
      const card: TradePreviewCard = {
        id: item.id,
        name,
        rarity: item.rarity ?? ownedCard?.rarity ?? 'common',
        category: item.category ?? ownedCard?.category ?? 'Animal',
        cosmetics: item.cosmetics,
      };
      return <div className="tm-bundle-card" key={item.id}>
        <div className="tm-bundle-card-head">
          <span className="tm-bundle-card-name">{item.quantity} × {name}</span>
          <button className="tm-variant-preview-button" type="button" aria-expanded={previewOpen}
            onClick={() => setPreviewCardId(previewOpen ? null : item.id)}
            aria-label={`${previewOpen ? 'Hide' : 'Preview'} ${name} card`}
            data-testid={`button-preview-bundle-card-${testId}-${item.id}`}>
            <Eye size={14} />{previewOpen ? 'Hide card' : 'Preview full card'}
          </button>
        </div>
          {previewOpen && <TradeCardArtPreview card={card}
          testId={`trade-card-preview-${testId}-${item.id}`} />}
      </div>;
    })}
    {(bundle.graded_cards ?? []).map(item => {
      const previewKey = `graded:${item.id}`;
      const previewOpen = previewCardId === previewKey;
      const card: TradePreviewCard = {
        id: item.card_id,
        name: item.name,
        rarity: item.rarity,
        category: item.category,
        element: item.element,
        power: item.power,
        cosmetics: item.cosmetics,
        grade: item.grade,
      };
      return <div className="tm-bundle-card" key={`graded-${item.id}`}>
        <div className="tm-bundle-card-head">
          <span className="tm-bundle-card-name">1 × {item.name} · BFA Grade {item.grade}/10</span>
          <button className="tm-variant-preview-button" type="button" aria-expanded={previewOpen}
            onClick={() => setPreviewCardId(previewOpen ? null : previewKey)}
            aria-label={`${previewOpen ? 'Hide' : 'Preview'} ${item.name}, grade ${item.grade}`}>
            <Eye size={14} />{previewOpen ? 'Hide card' : 'Preview full card'}
          </button>
        </div>
        {previewOpen && <TradeCardArtPreview card={card} testId={`trade-graded-bundle-preview-${testId}-${item.id}`} />}
      </div>;
    })}
    {!summary.resources.length && !summary.pieces.length && !bundle.cards.length && !(bundle.graded_cards?.length) && !(bundle.trophies?.length) && <em>No items included</em>}
  </div>;
}

function statusLabel(status: TradeOffer['status'] | TradeOwnListing['status']) {
  return status.replaceAll('_', ' ');
}

export function TradingMarketPage() {
  const [page, setPage] = useState(emptyState());
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState('');
  const [listingFormOpen, setListingFormOpen] = useState(false);
  const [marketView, setMarketView] = useState<'browse' | 'listings' | 'offers'>('browse');
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [listingBundle, setListingBundle] = useState<TradeBundle>(emptyTradeBundle());
  const [offerFor, setOfferFor] = useState<TradeListing | null>(null);
  const [offerBundle, setOfferBundle] = useState<TradeBundle>(emptyTradeBundle());
  const [offerNote, setOfferNote] = useState('');
  const [counterFor, setCounterFor] = useState<TradeOffer | null>(null);
  const [counterBundle, setCounterBundle] = useState<TradeBundle>(emptyTradeBundle());
  const form = useForm<{ title: string; description: string }>({ defaultValues: { title: '', description: '' } });
  const listingTitle = useWatch({ control: form.control, name: 'title' }) ?? '';
  const listingDescription = useWatch({ control: form.control, name: 'description' }) ?? '';
  const latestRefresh = useRef(0);
  const listingAvatarIds = useMemo(() => [...new Set((page.state?.listings ?? [])
    .map(listing => listing.seller_id)
    .filter((id): id is string => !!id))], [page.state?.listings]);
  const listingAvatars = usePlayerAvatars(listingAvatarIds, undefined, undefined, undefined, 'market');

  const refresh = useCallback(async (quiet = false) => {
    const current = ++latestRefresh.current;
    if (!quiet) setRefreshing(true);
    try {
      const state = await loadTradingMarket();
      if (current === latestRefresh.current) setPage({ state, loading: false, error: '' });
    } catch (error) {
      if (current === latestRefresh.current) setPage(previous => ({ ...previous, loading: false, error: playerErrorMessage(error, 'Trading market could not be loaded.') }));
    } finally {
      if (current === latestRefresh.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onFocus = () => { void refresh(true); };
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(true); }, 15000);
    return () => { window.removeEventListener('focus', onFocus); window.clearInterval(timer); };
  }, [refresh]);

  const act = async (action: Parameters<typeof runTradingMarketAction>[0], payload: Record<string, unknown>, key: string) => {
    if (page.state?.trade_allowed === false) {
      setNotice({ tone: 'error', text: 'Trading is locked for your new account during its first seven days.' });
      return false;
    }
    setBusy(key);
    setNotice(null);
    try {
      const result = await runTradingMarketAction(action, payload);
      latestRefresh.current += 1;
      setPage({ state: result.state, loading: false, error: '' });
      setNotice({ tone: 'success', text: result.message || (result.already_applied ? 'This action was already applied.' : 'Trade updated.') });
      return true;
    } catch (error) {
      setNotice({ tone: 'error', text: playerErrorMessage(error, 'The trade could not be updated. Please try again.') });
      return false;
    } finally { setBusy(''); }
  };

  const state = page.state;
  const inventory = state?.inventory;
  const myListings = state?.my_listings.filter(listing => listing.status !== 'withdrawn') ?? [];
  const tradeLocked = state?.trade_allowed === false;
  const submitListing = form.handleSubmit(async values => {
    if (await act('create_listing', { ...values, assets: listingBundle }, 'create')) {
      form.reset(); setListingBundle(emptyTradeBundle()); setListingFormOpen(false);
    }
  });
  const submitOffer = async () => {
    if (!offerFor) return;
    if (await act('make_offer', { listing_id: offerFor.id, assets: offerBundle, buyer_note: offerNote.trim() }, `offer-${offerFor.id}`)) {
      closeOffer();
    }
  };
  const openOffer = (listing: TradeListing) => {
    setOfferBundle(emptyTradeBundle());
    setOfferNote('');
    setOfferFor(listing);
  };
  const closeOffer = () => {
    setOfferFor(null);
    setOfferBundle(emptyTradeBundle());
    setOfferNote('');
  };
  const submitCounter = async () => {
    if (!counterFor) return;
    if (await act('counter_offer', { offer_id: counterFor.id, assets: counterBundle }, `counter-${counterFor.id}`)) {
      setCounterFor(null); setCounterBundle(emptyTradeBundle());
    }
  };

  return <main className="trading-market-page">
    <ShopNavigation />
    <header className="tm-hero">
      <div className="tm-hero-copy"><div className="tm-kicker"><ArrowLeftRight size={15} /> THE EXCHANGE</div>
        <h1>Trading <span>Market</span></h1>
        <p>Trade your extras, including a graded card’s only copy. Your Care Den pet and one ungraded copy stay yours.</p>
      </div>
      <div className="tm-hero-side"><div className="tm-live"><span /> Persistent listings</div>
      </div>
    </header>
    <div className="tm-toolbar">
      <div className="tm-safety"><ShieldCheck size={17} /><span>One ungraded copy and your Care Den pet stay yours; graded cards trade individually.</span></div>
      <button className="btn secondary tm-refresh" type="button" onClick={() => void refresh()} disabled={refreshing} data-testid="button-refresh-market">
        {refreshing ? <LoaderCircle size={16} className="tm-spin" /> : <RefreshCw size={16} />} Refresh
      </button>
    </div>
    {notice && <div className={`tm-notice ${notice.tone}`} role="status" data-testid="status-market-action">{notice.text}</div>}
    {page.error && <div className="tm-error" role="alert" data-testid="status-market-error"><div><b>Market unavailable</b><span>{page.error}</span></div>
      <button className="btn secondary" onClick={() => void refresh()} type="button" data-testid="button-retry-market">Retry</button></div>}

    {page.loading && !state ? <div className="tm-skeleton" aria-label="Loading trading market" data-testid="loading-market">
      <div /><div /><div />
    </div> : state && inventory ? <>
      {tradeLocked && <div className="tm-notice locked" role="status" data-testid="notice-trade-cooldown">
        <div><b>Trading unlocks after your first 7 days</b><span>You can browse listings now. Trading becomes available {state.trade_unlocks_at ? new Date(state.trade_unlocks_at).toLocaleString() : 'after your account has been active for seven days'}.</span></div>
      </div>}
      {!tradeLocked && <section className={`tm-create-panel ${listingFormOpen ? 'is-open' : ''}`} aria-labelledby="create-listing-title">
        <div className="tm-create-heading">
          <span className="tm-heading-mark"><Plus size={18} /></span>
          <div><span className="tm-kicker">YOUR NEXT TRADE</span><h2 id="create-listing-title">Create a listing</h2>
            {listingFormOpen && <p>Choose what to offer. Nothing transfers until a trade is accepted.</p>}
          </div>
          <button className="btn secondary tm-create-toggle" type="button" aria-expanded={listingFormOpen}
            onClick={() => setListingFormOpen(open => !open)} data-testid="button-toggle-create-listing">
            {listingFormOpen ? 'Close' : 'Start listing'}
          </button>
        </div>
        {listingFormOpen && <Form {...form}><form id="tm-listing-form" className="tm-listing-form" onSubmit={submitListing}>
          <div className="tm-listing-fields">
            <FormField control={form.control} name="title" rules={{ required: 'Add a short title.', maxLength: { value: 80, message: 'Keep the title under 80 characters.' } }} render={({ field }) =>
              <FormItem><FormLabel>Listing title</FormLabel><FormControl><input {...field} placeholder="What are you looking for?" maxLength={80} data-testid="input-listing-title" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="description" rules={{ maxLength: { value: 500, message: 'Keep the description under 500 characters.' } }} render={({ field }) =>
              <FormItem><FormLabel>Details <span className="tm-optional">Optional</span></FormLabel><FormControl><textarea {...field} rows={2} placeholder="Add any trade notes or preferences." maxLength={500} data-testid="input-listing-description" /></FormControl><FormMessage /></FormItem>} />
          </div>
          <BundleComposer inventory={inventory} value={listingBundle} onChange={setListingBundle} label="Items included in listing" />
          <div className="tm-submit-row"><span>Nothing transfers until an offer is accepted.</span>
            <button className="btn" type="submit" disabled={!!busy || tradeLocked} data-testid="button-create-listing">{busy === 'create' ? 'Publishing…' : 'Publish listing'}</button>
          </div>
          <details className="tm-live-preview" data-testid="preview-listing">
            <summary><span className="tm-kicker">Preview your listing</span><span>Only you can see this until it’s published.</span></summary>
            <article className="tm-listing-card tm-listing-preview-card">
              <div className="tm-card-top"><div className="tm-seller"><div className="tm-avatar">Y</div>
                <span><b>Your listing</b><small>Posted just now</small></span></div>
                <span className="tm-preview-pill">Preview</span>
              </div>
              <h3>{listingTitle.trim() || 'Your listing title'}</h3>
              {listingDescription.trim() && <p className="tm-description">{listingDescription.trim()}</p>}
              <div className="tm-bundle-label">YOUR BUNDLE</div>
              <BundleSummary bundle={listingBundle} inventory={inventory} testId="bundle-listing-preview" />
            </article>
          </details>
        </form></Form>}
      </section>}

      <div className="tm-market-tabs" role="group" aria-label="Trading market views">
        <button type="button" className={marketView === 'browse' ? 'active' : ''} aria-pressed={marketView === 'browse'}
          onClick={() => setMarketView('browse')} data-testid="button-market-tab-browse">Browse <span>{state.listings.length}</span></button>
        <button type="button" className={marketView === 'listings' ? 'active' : ''} aria-pressed={marketView === 'listings'}
          onClick={() => setMarketView('listings')} data-testid="button-market-tab-listings">My listings <span>{myListings.length}</span></button>
        <button type="button" className={marketView === 'offers' ? 'active' : ''} aria-pressed={marketView === 'offers'}
          onClick={() => setMarketView('offers')} data-testid="button-market-tab-offers">Offers <span>{state.offers.filter(offer => ['pending_seller', 'pending_buyer'].includes(offer.status)).length}</span></button>
      </div>

      {marketView === 'browse' && <section className="tm-market-section" aria-labelledby="browse-listings-title">
        <div className="tm-section-heading"><div><span className="tm-kicker">COMMUNITY TRADES</span><h2 id="browse-listings-title">Open listings <small>{state.listings.length}</small></h2>
          <p>Browse bundles posted by the community.</p></div></div>
        {state.listings.length ? <div className="tm-listing-grid">{state.listings.map(listing => {
          const sellerAvatar = listingAvatars.get(listing.seller_id ?? '');
          const sellerAvatarUrl = sellerAvatar?.avatar_url
            ?? (listing.seller_avatar?.startsWith('https://') ? listing.seller_avatar : null);
          return <article className="tm-listing-card" key={listing.id} data-testid={`card-listing-${listing.id}`}>
            <div className="tm-card-top"><div className="tm-seller">
               <PlayerAvatar
                 name={listing.seller_username}
                 imageUrl={sellerAvatarUrl}
                 borderKey={sellerAvatar?.avatar_border}
                 hatKey={sellerAvatar?.avatar_hat}
                 size={38}
                 className="tm-seller-avatar"
                  eagerImage
               />
              <span><b>{listing.seller_username}</b><small>Posted {formatDate(listing.created_at)}</small></span></div>
               <span className="tm-offer-count"><HandCoins size={14} /> {listing.offer_count == null ? 'Open listing' : `${listing.offer_count} offers`}</span></div>
            <h3>{listing.title}</h3>{listing.description && <p className="tm-description">{listing.description}</p>}
            <div className="tm-bundle-label">THEIR BUNDLE</div><BundleSummary bundle={listing.assets} inventory={inventory} testId={`bundle-listing-${listing.id}`} />
            <div className="tm-card-actions">{listing.is_mine
               ? <button className="btn secondary" type="button" onClick={() => void act('withdraw_listing', { listing_id: listing.id }, `withdraw-${listing.id}`)} disabled={!!busy || tradeLocked} data-testid={`button-withdraw-listing-${listing.id}`}><Trash2 size={15} /> Withdraw</button>
                : <button className="btn" type="button" onClick={() => openOffer(listing)} disabled={!!busy || tradeLocked} data-testid={`button-make-offer-${listing.id}`}><ArrowLeftRight size={15} /> Make an offer</button>}
            </div>
          </article>;
        })}</div> : <div className="tm-empty"><Package size={22} /><b>No open listings yet</b><span>Be the first to put a bundle on the market.</span></div>}
      </section>}

      {marketView === 'listings' && <section className="tm-market-section tm-own-section" aria-labelledby="my-listings-title">
        <div className="tm-section-heading"><div><span className="tm-kicker">YOUR POSTS</span><h2 id="my-listings-title">My listings <small>{myListings.length}</small></h2></div></div>
          {myListings.length ? <div className="tm-compact-list">{myListings.map((listing: TradeOwnListing) =>
            <article className="tm-compact-card" key={listing.id} data-testid={`my-listing-${listing.id}`}>
              <div className="tm-compact-head"><div><h3>{listing.title}</h3><small>{formatDate(listing.created_at)}</small></div><span className={`tm-status ${listing.status}`}>{statusLabel(listing.status)}</span></div>
              {listing.description && <p>{listing.description}</p>}<BundleSummary bundle={listing.assets} inventory={inventory} testId={`bundle-my-listing-${listing.id}`} />
              {listing.buyer_username && <div className="tm-result-note">Completed with {listing.buyer_username}</div>}
               {listing.status === 'active' && <button className="tm-text-button" type="button" onClick={() => void act('withdraw_listing', { listing_id: listing.id }, `withdraw-own-${listing.id}`)} disabled={!!busy || tradeLocked} data-testid={`button-withdraw-own-${listing.id}`}><X size={14} /> Withdraw listing</button>}
            </article>)}</div> : <div className="tm-empty compact"><span>You have no listings. Your next trade starts above.</span></div>}
      </section>}

      {marketView === 'offers' && <section className="tm-market-section tm-offers-section" aria-labelledby="market-offers-title">
        <div className="tm-section-heading"><div><span className="tm-kicker">TRADE DESK</span><h2 id="market-offers-title">Offers <small>{state.offers.filter(offer => ['pending_seller', 'pending_buyer'].includes(offer.status)).length} open</small></h2></div></div>
          {state.offers.length ? <div className="tm-compact-list">{state.offers.map(offer =>
            <article className="tm-offer-card" key={offer.id} data-testid={`card-offer-${offer.id}`}>
              <div className="tm-compact-head"><div><h3>{offer.listing_title}</h3><small>{offer.is_seller ? `Offer from ${offer.buyer_username}` : `Offer to ${offer.seller_username}`} · {formatDate(offer.updated_at)}</small></div>
                <span className={`tm-status ${offer.status}`}>{statusLabel(offer.status)}</span></div>
              <div className="tm-trade-bundles"><div><b>{offer.buyer_username} sends</b><BundleSummary bundle={offer.buyer_assets} inventory={inventory} testId={`bundle-offer-buyer-${offer.id}`} /></div>
                <ArrowLeftRight size={17} aria-hidden="true" /><div><b>{offer.seller_username} sends</b><BundleSummary bundle={offer.seller_assets} inventory={inventory} testId={`bundle-offer-seller-${offer.id}`} /></div></div>
               {(offer.buyer_note ?? '').trim() && <aside className="tm-buyer-note" data-testid={`text-offer-note-${offer.id}`}>
                 <strong>{offer.is_seller ? `Note from ${offer.buyer_username}` : 'Your note to the seller'}</strong>
                 <p>{offer.buyer_note}</p>
               </aside>}
              <div className="tm-escrow-mini"><ShieldCheck size={14} /> Sent bundles remain held until this offer closes.</div>
              {offer.counter_count > 0 && <small className="tm-counter-count">{offer.counter_count} counteroffer{offer.counter_count === 1 ? '' : 's'} in this exchange</small>}
              <div className="tm-card-actions tm-offer-actions">
                {offer.status === 'pending_seller' && offer.is_seller && <><button className="btn" type="button" onClick={() => void act('accept_offer', { offer_id: offer.id }, `accept-${offer.id}`)} disabled={!!busy || tradeLocked} data-testid={`button-accept-offer-${offer.id}`}><Check size={15} /> Accept</button>
                  <button className="btn secondary" type="button" onClick={() => void act('decline_offer', { offer_id: offer.id }, `decline-${offer.id}`)} disabled={!!busy || tradeLocked} data-testid={`button-decline-offer-${offer.id}`}><X size={15} /> Decline</button>
                  {offer.listing_active && <button className="btn secondary" type="button" onClick={() => { setCounterFor(offer); setCounterBundle(emptyTradeBundle()); }} disabled={!!busy || tradeLocked} data-testid={`button-counter-offer-${offer.id}`}>Counter</button>}</>}
                {offer.status === 'pending_buyer' && offer.is_buyer && <><button className="btn" type="button" onClick={() => void act('accept_offer', { offer_id: offer.id }, `accept-counter-${offer.id}`)} disabled={!!busy || tradeLocked} data-testid={`button-accept-counter-${offer.id}`}><Check size={15} /> Accept counter</button>
                  <button className="btn secondary" type="button" onClick={() => void act('decline_offer', { offer_id: offer.id }, `decline-counter-${offer.id}`)} disabled={!!busy || tradeLocked} data-testid={`button-decline-counter-${offer.id}`}><X size={15} /> Decline counter</button>
                  {offer.listing_active && <button className="btn secondary" type="button" onClick={() => { setCounterFor(offer); setCounterBundle(emptyTradeBundle()); }} disabled={!!busy || tradeLocked} data-testid={`button-counter-response-${offer.id}`}>Counter</button>}</>}
                {((offer.status === 'pending_seller' && offer.is_buyer) || (offer.status === 'pending_buyer' && offer.is_seller)) && <button className="tm-text-button" type="button" onClick={() => void act('cancel_offer', { offer_id: offer.id }, `cancel-${offer.id}`)} disabled={!!busy || tradeLocked} data-testid={`button-cancel-offer-${offer.id}`}><X size={14} /> Withdraw current proposal</button>}
              </div>
            </article>)}</div> : <div className="tm-empty compact"><span>No offers yet. Offers on your listings will appear here.</span></div>}
      </section>}
    </> : null}

    {offerFor && inventory && <div className="tm-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeOffer(); }}>
      <section className="tm-modal" role="dialog" aria-modal="true" aria-labelledby="offer-dialog-title" data-testid="dialog-make-offer">
        <button className="btn secondary tm-modal-close" type="button" onClick={closeOffer} aria-label="Back to market" data-testid="button-close-offer"><ArrowLeft size={15} />Back</button>
        <span className="tm-kicker">PROPOSE A SWAP</span><h2 id="offer-dialog-title">Offer on “{offerFor.title}”</h2>
        <p>The listing remains open until an offer is accepted. Your sent bundle is held until this offer closes.</p>
        <div className="tm-bundle-label">THEIR BUNDLE</div><BundleSummary bundle={offerFor.assets} inventory={inventory} testId="bundle-target-offer" />
        <BundleComposer inventory={inventory} value={offerBundle} onChange={setOfferBundle} label="Your offer bundle" />
        <label className="tm-seller-note" data-testid="field-offer-seller-note">
          <span>Note to the seller <small>Optional · up to 500 characters</small></span>
          <textarea value={offerNote} onChange={event => setOfferNote(event.target.value.slice(0, 500))}
            rows={3} maxLength={500} placeholder="Add a message about your offer." data-testid="input-offer-seller-note" />
          <small className="tm-note-count">{offerNote.length}/500</small>
        </label>
        <div className="tm-modal-actions"><button type="button" className="btn secondary" onClick={closeOffer} data-testid="button-dismiss-offer">Back</button>
          <button type="button" className="btn" onClick={() => void submitOffer()} disabled={!!busy} data-testid="button-submit-offer">{busy.startsWith('offer-') ? 'Sending…' : 'Send offer'}</button></div>
      </section>
    </div>}

    {counterFor && inventory && <div className="tm-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setCounterFor(null); }}>
      <section className="tm-modal" role="dialog" aria-modal="true" aria-labelledby="counter-dialog-title" data-testid="dialog-counter-offer">
        <button className="btn secondary tm-modal-close" type="button" onClick={() => setCounterFor(null)} aria-label="Back to market" data-testid="button-close-counter"><ArrowLeft size={15} />Back</button>
        <span className="tm-kicker">REVISE THE EXCHANGE</span><h2 id="counter-dialog-title">Counteroffer</h2>
        <p>Both bundles in the current offer are shown below. Choose the bundle you want to send back.</p>
        <div className="tm-trade-bundles tm-counter-current"><div><b>{counterFor.buyer_username} sends</b><BundleSummary bundle={counterFor.buyer_assets} inventory={inventory} testId={`bundle-counter-current-buyer-${counterFor.id}`} /></div>
          <ArrowLeftRight size={17} /><div><b>{counterFor.seller_username} sends</b><BundleSummary bundle={counterFor.seller_assets} inventory={inventory} testId={`bundle-counter-current-seller-${counterFor.id}`} /></div></div>
        <BundleComposer inventory={inventory} value={counterBundle} onChange={setCounterBundle} label="Counteroffer bundle" />
        <div className="tm-modal-actions"><button type="button" className="btn secondary" onClick={() => setCounterFor(null)} data-testid="button-dismiss-counter">Back</button>
          <button type="button" className="btn" onClick={() => void submitCounter()} disabled={!!busy} data-testid="button-submit-counter">{busy.startsWith('counter-') ? 'Sending…' : 'Send counteroffer'}</button></div>
      </section>
    </div>}
  </main>;
}

export default TradingMarketPage;
